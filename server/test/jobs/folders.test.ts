// Folder limits through the real job route, and the check runner with real commands.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoster } from '@bb/shared';
import { createServer } from '../../src/app';
import { runCheck } from '../../src/jobs/check';

vi.setConfig({ testTimeout: 20_000 });
const FAKE = resolve(__dirname, '../fixtures/fake-claude.mjs');
const roster = loadRoster('fictional');
let srv: Awaited<ReturnType<typeof createServer>> | undefined;
afterEach(async () => { await srv?.close(); srv = undefined; });
const folder = () => mkdtempSync(join(tmpdir(), 'bb proj-'));

describe('one editing job per folder', () => {
  it('refuses a second one in the same or a nested folder until the first is dismissed; read-only jobs may share', async () => {
    const dir = folder();
    srv = await createServer({ stateFile: join(dir, 'state.json'), roster, port: 0, claudeBin: `node ${FAKE}` });
    const post = async (path: string, body: object = {}) => {
      const r = await fetch(`http://127.0.0.1:${srv!.port}${path}`, { method: 'POST', body: JSON.stringify(body),
        headers: { 'x-ballpark-token': srv!.token } });
      return { status: r.status, body: await r.json() as { id: string; error?: string } };
    };
    const cwd = folder();
    mkdirSync(join(cwd, 'sub'));
    const start = (player: number, play: string, at: string) =>
      post('/api/jobs', { playerId: roster[player]!.id, play, task: 'HANG', cwd: at });
    const first = await start(0, 'free', cwd);
    expect(first.status).toBe(200);
    for (const at of [cwd, join(cwd, 'sub')]) {
      expect(await start(1, 'free', at)).toMatchObject({ status: 409, body: { error: expect.stringMatching(/that folder/) } });
    }
    expect((await start(1, 'research', cwd)).status).toBe(200);
    expect((await post(`/api/jobs/${first.body.id}/dismiss`, { stop: true })).status).toBe(200);
    expect((await start(2, 'free', join(cwd, 'sub'))).status).toBe(200);
    // The routes of the old AI manager are gone.
    expect((await post('/api/goal', { text: 'x', cwd })).status).toBe(404);
  });
});

describe('runCheck', () => {
  it('stops a command that takes too long', async () => {
    const r = await runCheck('node -e "setTimeout(()=>{},60000)"', folder(), 500).done;
    expect(r.passed).toBe(false);
    expect(r.output).toMatch(/stopped after/);
  });

  it('does not wait for a program the command left running in the background', async () => {
    const js = "require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'inherit',detached:true}).unref()";
    const t0 = Date.now();
    expect((await runCheck(`node -e "${js}"`, folder()).done).passed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(6000);
  });
});
