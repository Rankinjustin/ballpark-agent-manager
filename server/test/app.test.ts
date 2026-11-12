import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { WebSocket } from 'ws';
import { loadRoster } from '@bb/shared';
import { createServer } from '../src/app';

let srv: Awaited<ReturnType<typeof createServer>> | undefined;
afterEach(async () => { await srv?.close(); srv = undefined; });

const start = async () => {
  srv = await createServer({
    stateFile: join(mkdtempSync(join(tmpdir(), 'bb-app-')), 'state.json'),
    roster: loadRoster('brewers2026'), port: 0,
  });
  return `http://127.0.0.1:${srv.port}`;
};
const ev = { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: 'fix it' };
const post = (base: string, body: string) =>
  fetch(base + '/hook', { method: 'POST', body, headers: { 'content-type': 'application/json' } });

describe('server', () => {
  it('POST /hook then GET /state shows the player working', async () => {
    const base = await start();
    expect((await post(base, JSON.stringify(ev))).status).toBe(204);
    const s = await (await fetch(base + '/state')).json();
    expect(s.assignments).toHaveLength(1);
    expect(s.assignments[0].status).toBe('working');
  });

  it('ws client receives state after a hook', async () => {
    const base = await start();
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    const msgs: any[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
    await new Promise((r) => ws.once('open', r));
    await new Promise((r) => setTimeout(r, 100));
    expect(msgs[0].type).toBe('state');
    expect(msgs[0].state.assignments).toHaveLength(0);
    await post(base, JSON.stringify(ev));
    await new Promise((r) => setTimeout(r, 200));
    expect(msgs.at(-1).state.assignments[0].status).toBe('working');
    ws.close();
  });

  it('bad JSON body gives 400 and server keeps running', async () => {
    const base = await start();
    expect((await post(base, '{nope')).status).toBe(400);
    expect((await post(base, '{"foo":1}')).status).toBe(400);
    expect((await fetch(base + '/state')).status).toBe(200);
  });

  it('foreign Origin gets 403 on POST /hook; allowed and absent Origins pass', async () => {
    const base = await start();
    const h = (origin: string) => ({ 'content-type': 'application/json', origin });
    const body = JSON.stringify(ev);
    expect((await fetch(base + '/hook', { method: 'POST', body, headers: h('http://evil.example') })).status).toBe(403);
    expect((await fetch(base + '/hook', { method: 'POST', body, headers: h('http://localhost:5173') })).status).toBe(204);
    expect((await fetch(base + '/hook', { method: 'POST', body, headers: h(base) })).status).toBe(204);
    expect((await post(base, body)).status).toBe(204);
    expect((await fetch(base + '/state', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
  });

  it('foreign Origin is refused on WS upgrade', async () => {
    const base = await start();
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: 'http://evil.example' });
    const err = await new Promise<Error>((r) => ws.once('error', r));
    expect(String(err.message)).toContain('403');
    const ok = new WebSocket(base.replace('http', 'ws') + '/ws', { origin: 'http://localhost:5173' });
    await new Promise((r) => ok.once('open', r));
    ok.close();
  });

  it('bad Host header gets 403; vite-style hosts pass', async () => {
    const base = await start();
    const get = (host: string) => new Promise<number>((resolve, reject) => {
      const r = request(base + '/state', { headers: { host } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      r.on('error', reject); r.end();
    });
    expect(await get('evil.example')).toBe(403);
    expect(await get('evil.example:' + srv!.port)).toBe(403);
    expect(await get('localhost:' + srv!.port)).toBe(200);
    expect(await get('localhost:5173')).toBe(200);
    expect(await get('127.0.0.1:5173')).toBe(200);
  });

  it('oversize body gets a delivered 413 and server keeps running', async () => {
    const base = await start();
    const r = await post(base, 'x'.repeat(1024 * 1024 + 10));
    expect(r.status).toBe(413);
    expect((await fetch(base + '/state')).status).toBe(200);
  });
});
