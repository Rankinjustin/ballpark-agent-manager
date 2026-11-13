import { describe, it, expect, afterEach, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoster } from '@bb/shared';
import type { BallparkState } from '@bb/shared';
import { createServer, type ServerOpts } from '../../src/app';

// Each test spawns the fake claude (a real node process).
vi.setConfig({ testTimeout: 20_000 });

const FAKE = resolve(__dirname, '../fixtures/fake-claude.mjs');
const roster = loadRoster('brewers2026');
const srvs: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => { for (const s of srvs.splice(0)) await s.close(); });

async function start(extra: Partial<ServerOpts> & { dir?: string } = {}) {
  const dir = extra.dir ?? mkdtempSync(join(tmpdir(), 'bb dugout-'));
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster, port: 0,
    claudeBin: `node ${FAKE}`, waitMs: 300, ...extra });
  srvs.push(s);
  const base = `http://127.0.0.1:${s.port}`;
  const raw = async (method: string, path: string, headers: Record<string, string>, body?: unknown) => {
    const r = await fetch(base + path, { method, headers,
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
  };
  /** A UI call with the global token. */
  const api = (method: string, path: string, body?: unknown) =>
    raw(method, path, { 'x-ballpark-token': s.token }, body);
  /** An MCP call for job `id` with that job's own secret (or `secret`). */
  const mcp = (id: string, method: string, rest: string, body?: unknown, secret = secretOf(dir, id)) =>
    raw(method, `/api/mcp/${id}/${rest}`, { 'x-ballpark-job-secret': secret }, body);
  const state = async (): Promise<BallparkState> =>
    (await fetch(base + '/state', { headers: { 'x-ballpark-token': s.token } })).json();
  return { s, dir, api, mcp, raw, state };
}

const secretOf = (dir: string, id: string): string =>
  existsSync(join(dir, 'jobs', id, 'job.json'))
    ? JSON.parse(readFileSync(join(dir, 'jobs', id, 'job.json'), 'utf8')).secret ?? '' : '';
const fakeEnv = async (dir: string, id: string) => {
  const f = join(dir, 'jobs', id, 'fake-argv.json');
  for (let i = 0; i < 300 && !existsSync(f); i++) await new Promise((r) => setTimeout(r, 25));
  return JSON.parse(readFileSync(f, 'utf8')).env as Record<string, string | undefined>;
};
const waitUntil = async (f: () => Promise<boolean>) => {
  for (let i = 0; i < 400; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error('timed out');
};

const cwd = () => mkdtempSync(join(tmpdir(), 'bb cwd-'));
/** A job whose fake claude stays alive without answering (HANG). */
const newJob = async (api: Awaited<ReturnType<typeof start>>['api'], playerId = roster[0]!.id) => {
  const r = await api('POST', '/api/jobs', { playerId, play: 'research', task: 'HANG', cwd: cwd() });
  expect(r.status).toBe(200);
  return r.body.id as string;
};

describe('dugout routes', () => {
  it('ask creates an open item and moves the job to dugout', async () => {
    const { api, mcp, state } = await start();
    const id = await newJob(api);
    const r = await mcp(id, 'POST', 'ask', { kind: 'question', text: 'Use db? password=hunter2' });
    expect(r.status).toBe(200);
    const job = (await state()).jobs.find((j) => j.id === id)!;
    expect(job.phase).toBe('dugout');
    expect(job.dugout).toHaveLength(1);
    expect(job.dugout[0]).toMatchObject({ id: r.body.itemId, kind: 'question' });
    expect(job.dugout[0]!.answer).toBeUndefined();
    expect(job.dugout[0]!.text).not.toContain('hunter2');
    expect((await state()).assignments.find((a) => a.sessionId === 'job:' + id)?.status).toBe('waiting');
    expect((await mcp(id, 'POST', 'ask', { kind: 'nope', text: 'x' })).status).toBe(400);
    expect((await mcp('nojob', 'POST', 'ask', { kind: 'question', text: 'x' }, 'x')).status).toBe(401);
  });

  it('wait returns pending then the answer after answer route', async () => {
    const { api, mcp, state } = await start();
    const id = await newJob(api);
    const { itemId } = (await mcp(id, 'POST', 'ask', { kind: 'plan', text: 'the plan' })).body;
    const t0 = Date.now();
    expect((await mcp(id, 'GET', `wait/${itemId}`)).body).toEqual({ pending: true });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    const waiting = mcp(id, 'GET', `wait/${itemId}`);
    await new Promise((r) => setTimeout(r, 50));
    expect((await api('POST', `/api/jobs/${id}/dugout/${itemId}/answer`, { answer: 'approved' })).status).toBe(200);
    expect((await waiting).body).toEqual({ answer: 'approved' });
    expect((await mcp(id, 'GET', `wait/${itemId}`)).body).toEqual({ answer: 'approved' });
    expect((await api('POST', `/api/jobs/${id}/dugout/${itemId}/answer`, { answer: 'again' })).status).toBe(409);
    expect((await api('POST', `/api/jobs/${id}/dugout/nope/answer`, { answer: 'x' })).status).toBe(404);
    expect((await state()).jobs.find((j) => j.id === id)!.phase).toBe('running');
  });

  it('answer persists across a server restart (reload from disk)', async () => {
    const a = await start();
    const id = await newJob(a.api);
    const { itemId } = (await a.mcp(id, 'POST', 'ask', { kind: 'question', text: 'still there?' })).body;
    await a.s.close();
    srvs.splice(srvs.indexOf(a.s), 1);
    const b = await start({ dir: a.dir });
    const job = (await b.state()).jobs.find((j) => j.id === id)!;
    expect(job.dugout.find((d) => d.id === itemId)?.answer).toBeUndefined();
    expect((await b.mcp(id, 'GET', `wait/${itemId}`)).body).toEqual({ pending: true });
    expect((await b.api('POST', `/api/jobs/${id}/dugout/${itemId}/answer`, { answer: 'yes' })).status).toBe(200);
    expect((await b.mcp(id, 'GET', `wait/${itemId}`)).body).toEqual({ answer: 'yes' });
  });

  it('pull releases waiters with __stopped__', async () => {
    const { api, mcp, state } = await start({ waitMs: 10_000 });
    const id = await newJob(api);
    const { itemId } = (await mcp(id, 'POST', 'ask', { kind: 'permission', text: 'Bash: ls' })).body;
    const waiting = mcp(id, 'GET', `wait/${itemId}`);
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    expect((await api('POST', `/api/jobs/${id}/pull`)).status).toBe(200);
    expect((await waiting).body).toEqual({ answer: '__stopped__' });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect((await state()).jobs.find((j) => j.id === id)!.phase).toBe('pulled');
    // A pulled job takes no new items (they would move it back to the dugout).
    expect((await mcp(id, 'POST', 'ask', { kind: 'question', text: 'x' })).status).toBe(409);
  });

  it('died answers open items with __stopped__; resume starts clean with the same secret', async () => {
    const { api, mcp, state, dir } = await start({ waitMs: 10_000 });
    const id = await newJob(api);
    const secret = secretOf(dir, id);
    const { itemId } = (await mcp(id, 'POST', 'ask', { kind: 'question', text: 'q?' })).body;
    const waiting = mcp(id, 'GET', `wait/${itemId}`);
    await new Promise((r) => setTimeout(r, 100));
    await waitUntil(async () => !!(await state()).jobs.find((j) => j.id === id)?.sessionId);
    expect((await api('POST', `/api/jobs/${id}/talk`, { text: 'CRASH' })).status).toBe(200);
    expect((await waiting).body).toEqual({ answer: '__stopped__' });
    await waitUntil(async () => (await state()).jobs.find((j) => j.id === id)!.phase === 'trainer');
    const died = (await state()).jobs.find((j) => j.id === id)!;
    expect(died.dugout.every((d) => d.answer !== undefined)).toBe(true);
    expect((await api('POST', `/api/jobs/${id}/resume`)).status).toBe(200);
    const after = (await state()).jobs.find((j) => j.id === id)!;
    expect(after.phase).toBe('running');
    expect(after.dugout.filter((d) => d.answer === undefined)).toHaveLength(0);
    expect(secretOf(dir, id)).toBe(secret);
  });
});

describe('job secret', () => {
  it('the job env has its own secret and no global token', async () => {
    const { api, dir } = await start();
    const id = await newJob(api);
    const env = await fakeEnv(dir, id);
    expect(env.BALLPARK_TOKEN).toBeUndefined();
    expect(env.BALLPARK_JOB_SECRET).toBe(secretOf(dir, id));
    expect(env.BALLPARK_JOB_SECRET).toMatch(/^[0-9a-f]{64}$/);
  });

  it("job A's secret can't ask or wait for job B; the global token can't use /api/mcp", async () => {
    const { s, api, mcp, dir } = await start();
    const a = await newJob(api, roster[0]!.id);
    const b = await newJob(api, roster[1]!.id);
    expect(secretOf(dir, a)).not.toBe(secretOf(dir, b));
    const { itemId } = (await mcp(b, 'POST', 'ask', { kind: 'question', text: 'b?' })).body;
    expect((await mcp(b, 'POST', 'ask', { kind: 'question', text: 'x' }, secretOf(dir, a))).status).toBe(401);
    expect((await mcp(b, 'GET', `wait/${itemId}`, undefined, secretOf(dir, a))).status).toBe(401);
    expect((await mcp(b, 'POST', 'step', { step: 'x' }, secretOf(dir, a))).status).toBe(401);
    expect((await api('POST', `/api/mcp/${b}/ask`, { kind: 'question', text: 'x' })).status).toBe(401);
    expect((await mcp(b, 'POST', 'ask', { kind: 'question', text: 'x' }, s.token)).status).toBe(401);
  });

  it('a job secret is refused on every non-MCP /api route', async () => {
    const { raw, mcp, api, dir } = await start();
    const id = await newJob(api);
    const secret = secretOf(dir, id);
    const { itemId } = (await mcp(id, 'POST', 'ask', { kind: 'permission', text: 'Bash: rm x' })).body;
    for (const h of [{ 'x-ballpark-job-secret': secret }, { 'x-ballpark-token': secret }] as Record<string, string>[]) {
      expect((await raw('POST', `/api/jobs/${id}/dugout/${itemId}/answer`, h, { answer: 'allow' })).status).toBe(401);
      expect((await raw('POST', `/api/jobs/${id}/pull`, h)).status).toBe(401);
      expect((await raw('POST', '/api/jobs', h, { playerId: roster[2]!.id, play: 'free', task: 'x', cwd: cwd() }))
        .status).toBe(401);
    }
  });
});

describe('job routes', () => {
  it('busy or unknown player is 409 before anything is spawned; the limit is 409 too', async () => {
    const { api, dir } = await start({ maxJobs: 1 });
    await newJob(api);
    const jobDirs = () => (existsSync(join(dir, 'jobs')) ? readdirSync(join(dir, 'jobs')).length : 0);
    expect(jobDirs()).toBe(1);
    const busy = await api('POST', '/api/jobs', { playerId: roster[0]!.id, play: 'free', task: 'x', cwd: cwd() });
    expect(busy).toEqual({ status: 409, body: { error: 'player busy' } });
    const unknown = await api('POST', '/api/jobs', { playerId: 'nobody', play: 'free', task: 'x', cwd: cwd() });
    expect(unknown.status).toBe(409);
    expect(jobDirs()).toBe(1);
    const full = await api('POST', '/api/jobs', { playerId: roster[1]!.id, play: 'free', task: 'x', cwd: cwd() });
    expect(full).toEqual({ status: 409, body: { error: "Bullpen's full: 1 players working" } });
    expect((await api('POST', '/api/jobs', { playerId: roster[1]!.id, play: 'x', task: 'x', cwd: cwd() })).status)
      .toBe(400);
    expect((await api('POST', '/api/jobs', { playerId: roster[1]!.id, play: 'free', task: 'x',
      cwd: join(dir, 'missing') })).status).toBe(400);
  });

  it('cwd must be an absolute local folder; it is stored resolved', async () => {
    const { api, state } = await start();
    const bad = (c: string) => api('POST', '/api/jobs', { playerId: roster[0]!.id, play: 'free', task: 'x', cwd: c });
    for (const c of ['relative\\dir', '.', '\\\\server\\share', '//server/share', '\\\\?\\C:\\x']) {
      expect((await bad(c)).status, c).toBe(400);
    }
    const base = cwd();
    const r = await bad(base + '/./');
    expect(r.status).toBe(200);
    expect(r.body.cwd).toBe(resolve(base));
    expect((await state()).jobs.find((j) => j.id === r.body.id)!.cwd).toBe(resolve(base));
  });

  it('step, talk and unknown jobs', async () => {
    const { api, mcp, state } = await start();
    const id = await newJob(api);
    expect((await mcp(id, 'POST', 'step', { step: 'Reading   hooks/' })).status).toBe(200);
    expect((await state()).jobs.find((j) => j.id === id)!.step).toBe('Reading hooks/');
    expect((await api('POST', `/api/jobs/${id}/talk`, { text: 'HANG more' })).status).toBe(200);
    expect((await api('POST', '/api/jobs/nojob/pull')).status).toBe(404);
    expect((await api('POST', `/api/jobs/${id}/talk`, {})).status).toBe(400);
  });
});

describe('real MCP server against the real routes', () => {
  it('ask_manager waits in the dugout until the manager answers; pull stops a permission prompt', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
    const { s, api, state, dir } = await start();
    const id = await newJob(api);
    const transport = new StdioClientTransport({ command: process.execPath, stderr: 'pipe',
      args: [resolve(__dirname, '../../../mcp/dist/index.js')],
      env: { ...process.env as Record<string, string>, BALLPARK_JOB: id, BALLPARK_JOB_SECRET: secretOf(dir, id),
        BALLPARK_URL: `http://127.0.0.1:${s.port}` } });
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(transport);
    try {
      const call = client.callTool({ name: 'ask_manager', arguments: { question: 'Summarise server/ too?' } });
      const open = async () => {
        for (let i = 0; i < 200; i++) {
          const d = (await state()).jobs.find((j) => j.id === id)!.dugout.find((x) => x.answer === undefined);
          if (d) return d;
          await new Promise((r) => setTimeout(r, 25));
        }
        throw new Error('no dugout item');
      };
      const q = await open();
      expect(q).toMatchObject({ kind: 'question', text: 'Summarise server/ too?' });
      await new Promise((r) => setTimeout(r, 700)); // past one 300 ms poll
      await api('POST', `/api/jobs/${id}/dugout/${q.id}/answer`, { answer: 'Yes, briefly.' });
      expect(((await call).content as { text: string }[])[0]!.text).toBe('Yes, briefly.');

      const perm = client.callTool({ name: 'permission', arguments: { tool_name: 'Bash', input: { command: 'ls' } } });
      const p = await open();
      expect(p).toMatchObject({ kind: 'permission', text: 'Bash: ls' });
      await api('POST', `/api/jobs/${id}/pull`);
      expect(JSON.parse(((await perm).content as { text: string }[])[0]!.text))
        .toEqual({ behavior: 'deny', message: 'Job stopped by the manager.' });
    } finally {
      await client.close();
    }
  });
});
