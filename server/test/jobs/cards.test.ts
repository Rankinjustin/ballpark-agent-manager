// The life of a job through the real routes, with the fake claude: what the owner sees as cards, and what a reply, Dismiss and
// a restart do.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cards, loadRoster } from '@bb/shared';
import type { BallparkState } from '@bb/shared';
import { createServer } from '../../src/app';

vi.setConfig({ testTimeout: 30_000 });
const FAKE = resolve(__dirname, '../fixtures/fake-claude.mjs');
const roster = loadRoster('fictional');
const srvs: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => { for (const s of srvs.splice(0)) await s.close(); });

async function setup(dir = mkdtempSync(join(tmpdir(), 'bb cards-'))) {
  const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster, port: 0, claudeBin: `node ${FAKE}`, waitMs: 300 });
  srvs.push(s);
  const base = `http://127.0.0.1:${s.port}`;
  const post = async (path: string, body: object = {}, headers: Record<string, string> = { 'x-ballpark-token': s.token }) => {
    const r = await fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : undefined };
  };
  const state = async (): Promise<BallparkState> => (await fetch(base + '/state', { headers: { 'x-ballpark-token': s.token } })).json();
  const job = async (id: string) => (await state()).jobs.find((j) => j.id === id)!;
  const start = async (player: number, task: string, play = 'research', cwd = mkdtempSync(join(tmpdir(), 'bb cwd-'))) => {
    const r = await post('/api/jobs', { playerId: roster[player]!.id, play, task, cwd });
    expect(r.status).toBe(200);
    return r.body.id as string;
  };
  const ask = async (id: string, body: object) => (await post(`/api/mcp/${id}/ask`, body, { 'x-ballpark-job-secret':
    JSON.parse(readFileSync(join(dir, 'jobs', id, 'job.json'), 'utf8')).secret })).body.itemId as string;
  const until = async (id: string, phase: string, result?: string) => {
    for (let i = 0; i < 400; i++) {
      const j = await job(id);
      if (j.phase === phase && (result === undefined || j.result === result)) return j;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`${id} never got to ${phase}: ${JSON.stringify(await job(id))}`);
  };
  return { s, dir, post, state, job, start, ask, until, cards: async () => cards(await state()) };
}

describe('a job and its cards', () => {
  it('result, reply, dismiss, and call back with another player', async () => {
    const t = await setup();
    const id = await t.start(0, 'look around');
    const { sessionId } = await t.until(id, 'finished');
    expect(await t.cards()).toMatchObject([{ kind: 'result', playerId: roster[0]!.id, text: 'done: look around' }]);

    expect((await t.post(`/api/jobs/${id}/reply`, { text: 'HANG and look again' })).status).toBe(200);
    expect(await t.cards()).toEqual([]);
    // A Dismiss meant for the old result does nothing to a player who is back at work.
    expect((await t.post(`/api/jobs/${id}/dismiss`)).status).toBe(409);
    await t.ask(id, { kind: 'question', text: 'which one?' });
    expect((await t.post(`/api/jobs/${id}/dismiss`)).status).toBe(409);
    expect((await t.cards())[0]!.kind).toBe('question');
    expect((await t.post(`/api/jobs/${id}/reply`, { text: 'enough' })).status).toBe(200);
    await t.until(id, 'finished', 'done: enough');

    const proc = t.s.jobs.procOf(id)!;
    expect((await t.post(`/api/jobs/${id}/dismiss`)).status).toBe(200);
    expect(await t.cards()).toEqual([]);
    expect((await t.state()).assignments).toEqual([]);
    for (let i = 0; i < 200 && proc.exitCode === null && proc.signalCode === null; i++) await new Promise((r) => setTimeout(r, 25));
    expect(proc.exitCode ?? proc.signalCode).not.toBeNull();

    // His player has other work by now, so someone else takes the same session.
    await t.start(0, 'HANG');
    expect((await t.post(`/api/jobs/${id}/reply`, { text: 'one more thing' })).status).toBe(200);
    const back = await t.until(id, 'finished', 'done: one more thing');
    expect(back.sessionId).toBe(sessionId);
    expect(back.playerId).not.toBe(roster[0]!.id);
    expect((await t.cards())[0]!.playerId).toBe(back.playerId);
  });

  it('a dismissed editing job gives up its folder, and gets it back only when it is free', async () => {
    const t = await setup();
    const cwd = mkdtempSync(join(tmpdir(), 'bb cwd-'));
    const a = await t.start(0, 'quick', 'free', cwd);
    await t.until(a, 'finished');
    await t.post(`/api/jobs/${a}/dismiss`);
    const b = await t.start(1, 'HANG', 'free', cwd);
    expect(await t.post(`/api/jobs/${a}/reply`, { text: 'more' })).toMatchObject({ status: 409, body: { error: expect.stringMatching(/that folder/) } });
    expect((await t.job(a)).phase).toBe('resting');
    await t.post(`/api/jobs/${b}/dismiss`, { stop: true });
    expect((await t.post(`/api/jobs/${a}/reply`, { text: 'more' })).status).toBe(200);
    await t.until(a, 'finished', 'done: more');
  });

  it("a helper's request is his own card; the job gives one result, after the helper is done", async () => {
    const t = await setup();
    const id = await t.start(0, 'HELPER');
    for (let i = 0; i < 400 && !(await t.job(id)).feed.includes('Bash'); i++) await new Promise((r) => setTimeout(r, 25));
    const { sessionId } = await t.job(id);
    await t.post('/hook', { hook_event_name: 'SubagentStart', session_id: sessionId, agent_id: 'ag1', agent_type: 'Explore', ballpark_job: id });
    const helper = (await t.state()).assignments.find((a) => a.parentSessionId === 'job:' + id)!;
    const item = await t.ask(id, { kind: 'permission', tool: 'Bash', input: { command: 'rm -r build\n&& ls' }, toolUseId: 'h1' });
    expect(await t.cards()).toMatchObject([{ id: item, helper: true, playerId: helper.playerId, text: 'Bash\ncommand:\nrm -r build\n&& ls' }]);
    expect((await t.job(id)).phase).toBe('working');
    expect((await t.post(`/api/jobs/${id}/dugout/${item}/answer`, { answer: 'allow' })).status).toBe(200);
    expect(await t.cards()).toEqual([]);
    await t.post(`/api/jobs/${id}/reply`, { text: 'HELPER-DONE' });
    await t.until(id, 'finished');
    expect(await t.cards()).toMatchObject([{ kind: 'result', text: 'late' }]);
    expect((await t.state()).assignments).toHaveLength(1);
  });

  it('a request too long to show in full can be denied, not allowed', async () => {
    const t = await setup();
    const id = await t.start(0, 'HANG');
    const item = await t.ask(id, { kind: 'permission', tool: 'Write', input: { file_path: 'a.txt', content: 'x '.repeat(15_000) } });
    expect((await t.cards())[0]!.cut).toBe(true);
    expect((await t.post(`/api/jobs/${id}/dugout/${item}/answer`, { answer: 'allow' })).status).toBe(409);
    expect((await t.post(`/api/jobs/${id}/dugout/${item}/answer`, { answer: 'deny' })).status).toBe(200);
  });

  it('after Ctrl+C and a new start: results and questions are still there and can be answered, cut-off work can be resumed', async () => {
    const a = await setup();
    const done = await a.start(0, 'look around');
    await a.until(done, 'finished'); // before the others start: cards are in order of time
    const asks = await a.start(1, 'HANG');
    const busy = await a.start(2, 'HANG');
    for (const id of [asks, busy]) for (let i = 0; i < 400 && !(await a.job(id)).sessionId; i++) await new Promise((r) => setTimeout(r, 25));
    const item = await a.ask(asks, { kind: 'question', text: 'which one?' });
    a.s.killAllSync(); // what the process does first on Ctrl+C
    await a.s.close();
    srvs.splice(0);

    const b = await setup(a.dir);
    expect((await b.cards()).map((c) => [c.jobId, c.kind])).toEqual([[asks, 'question'], [done, 'result'], [busy, 'broke']]);
    expect((await b.post(`/api/jobs/${asks}/dugout/${item}/answer`, { answer: 'the first' })).status).toBe(200);
    expect((await b.until(asks, 'finished')).result).toMatch(/which one\?[^]*the first/);
    expect((await b.post(`/api/jobs/${done}/reply`, { text: 'and now this' })).status).toBe(200);
    await b.until(done, 'finished', 'done: and now this');
    expect((await b.post(`/api/jobs/${busy}/resume`)).status).toBe(200);
    await b.until(busy, 'finished');
  });
});
