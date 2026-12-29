import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRoster } from '@bb/shared';
import { createServer, type ServerOpts } from '../src/app';
import { loginStart } from '../src/login';

// A scratch key: the tests never touch what really starts at sign-in.
const KEY = `HKCU\\Software\\BallparkTest-${process.pid}`;
const reg = (...args: string[]) => execFileSync('reg', args, { encoding: 'utf8', stdio: 'pipe' });

describe.skipIf(process.platform !== 'win32')('the entry in the Run list', () => {
  afterEach(() => { try { reg('delete', KEY, '/f'); } catch { /* not made */ } });
  it('is added once, belongs to one copy of the app, and is taken off without touching others', () => {
    const here = loginStart('C:\\My Söft & 100%\\ballpark\\server\\login.js', KEY)!;
    const other = loginStart('C:\\other\\server\\login.js', KEY)!;
    expect(here.on()).toBe(false);
    reg('add', KEY, '/v', 'Teams', '/d', 'teams.exe');
    here.set(true);
    here.set(true);
    expect([here.on(), other.on()]).toEqual([true, false]);
    other.set(false); // not its entry
    expect(here.on()).toBe(true);
    other.set(true);
    expect([here.on(), other.on()]).toEqual([false, true]);
    other.set(false);
    expect(other.on()).toBe(false);
    expect(reg('query', KEY)).toMatch(/Teams/);
    expect(reg('query', KEY)).not.toMatch(/Brewers Ballpark/);
    expect(() => loginStart('C:\\' + 'x'.repeat(260), KEY)!.set(true)).toThrow(/too long/);
  });
});

describe('the setting on the page', () => {
  const srvs: Awaited<ReturnType<typeof createServer>>[] = [];
  afterEach(async () => { for (const s of srvs.splice(0)) await s.close(); });
  const setup = async (o: Partial<ServerOpts>) => {
    const dir = mkdtempSync(join(tmpdir(), 'bb-login-'));
    const s = await createServer({ stateFile: join(dir, 'state.json'), dataDir: dir, roster: loadRoster('fictional'), port: 0, ...o });
    srvs.push(s);
    const call = (path: string, body?: object, token = s.token) => fetch(`http://127.0.0.1:${s.port}${path}`,
      { headers: { 'x-ballpark-token': token }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    return { call, on: async () => (await (await call('/state')).json()).startAtLogin };
  };

  it('is off until the owner turns it on, needs the built page, and is missing where it is not available', async () => {
    let on = false;
    const login = { on: () => on, set: (v: boolean) => { on = v; } };
    const t = await setup({ login, clientDir: tmpdir() });
    expect(await t.on()).toBe(false);
    expect((await t.call('/api/login', { on: true })).status).toBe(200);
    expect([on, await t.on()]).toEqual([true, true]);
    await t.call('/api/login', { on: false });
    expect([on, await t.on()]).toEqual([false, false]);
    expect((await (await setup({ login })).call('/api/login', { on: true })).status).toBe(409);
    const none = await setup({});
    expect(await none.on()).toBeUndefined();
    expect((await none.call('/api/login', { on: true })).status).toBe(409);
  });

  it('the page can stop the app, after its answer; nobody else can', async () => {
    const quit = vi.fn();
    const t = await setup({ quit });
    expect((await t.call('/api/quit', {}, 'wrong')).status).toBe(401);
    expect(quit).not.toHaveBeenCalled();
    expect((await t.call('/api/quit', {})).status).toBe(200);
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
  });
});
