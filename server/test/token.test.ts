import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { loadRoster } from '@bb/shared';
import { createServer } from '../src/app';

const srvs: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => { for (const s of srvs.splice(0)) await s.close(); });

const start = async (dir = mkdtempSync(join(tmpdir(), 'bb-tok-'))) => {
  const s = await createServer({
    stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('brewers2026'), port: 0,
  });
  srvs.push(s);
  return { s, dir, base: `http://127.0.0.1:${s.port}` };
};
const jobs = (base: string, token?: string) => fetch(base + '/api/jobs', {
  method: 'POST', body: '{}',
  headers: { 'content-type': 'application/json', ...(token === undefined ? {} : { 'x-ballpark-token': token }) },
});

describe('token', () => {
  it('POST /api/jobs without token -> 401', async () => {
    const { base } = await start();
    expect((await jobs(base)).status).toBe(401);
  });

  it('with wrong token -> 401', async () => {
    const { base } = await start();
    expect((await jobs(base, 'nope')).status).toBe(401);
    expect((await jobs(base, 'a'.repeat(64))).status).toBe(401);
  });

  it('with token -> not 401', async () => {
    const { base, dir } = await start();
    const token = readFileSync(join(dir, 'token'), 'utf8').trim();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect((await jobs(base, token)).status).not.toBe(401);
  });

  it('token file rewritten each start', async () => {
    const a = await start();
    const b = await start(a.dir);
    expect(b.s.token).not.toBe(a.s.token);
    expect(readFileSync(join(a.dir, 'token'), 'utf8').trim()).toBe(b.s.token);
  });

  it('/hook works without a token; /state needs it', async () => {
    const { base, s } = await start();
    const ev = { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'x' };
    const r = await fetch(base + '/hook', { method: 'POST', body: JSON.stringify(ev) });
    expect(r.status).toBe(204);
    expect((await fetch(base + '/state')).status).toBe(401);
    expect((await fetch(base + '/state', { headers: { 'x-ballpark-token': s.token } })).status).toBe(200);
  });

  it('a second server on a busy port fails with EADDRINUSE and leaves the running server token alone', async () => {
    const a = await start();
    const before = readFileSync(join(a.dir, 'token'), 'utf8');
    await expect(createServer({ stateFile: join(a.dir, 'state.json'), dataDir: a.dir,
      roster: loadRoster('brewers2026'), port: a.s.port })).rejects.toMatchObject({ code: 'EADDRINUSE' });
    expect(readFileSync(join(a.dir, 'token'), 'utf8')).toBe(before);
    expect((await jobs(a.base, before)).status).not.toBe(401);
  });
});

const raw = (base: string, path: string) => new Promise<number>((resolve, reject) => {
  const q = request({ host: '127.0.0.1', port: Number(new URL(base).port), path }, (x) => { x.resume(); resolve(x.statusCode ?? 0); });
  q.on('error', reject); q.end();
});

describe('api path guard', () => {
  it('/api itself, and paths with % or .., are guarded', async () => {
    const { base } = await start();
    expect(await raw(base, '/api')).toBe(401);
    expect(await raw(base, '/api/%6Aobs')).toBe(400);
    expect(await raw(base, '/api/a/../b')).toBe(400);
  });
});
