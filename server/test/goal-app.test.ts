import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRoster } from '@bb/shared';
import { createServer } from '../src/app';

let srv: Awaited<ReturnType<typeof createServer>> | undefined;
afterEach(async () => { await srv?.close(); srv = undefined; });

describe('/hook with a slow branch lookup', () => {
  it('answers 204 at once; the branch arrives later and re-broadcasts the goal', async () => {
    let release: (b: string) => void = () => {};
    let notify: () => void = () => {};
    srv = await createServer({
      stateFile: join(mkdtempSync(join(tmpdir(), 'bb-goal-')), 'state.json'), roster: loadRoster('brewers2026'), port: 0,
      gitInfo: (onChange) => {
        let branch: string | undefined;
        notify = onChange;
        return { branchOf: () => { release = (b) => { branch = b; notify(); }; return branch; } };
      },
    });
    const base = `http://127.0.0.1:${srv.port}`;
    const post = (o: object) => fetch(base + '/hook', { method: 'POST', body: JSON.stringify(o) });
    const t0 = Date.now();
    expect((await post({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: '/r', prompt: 'fix the span label' })).status).toBe(204);
    expect((await post({ hook_event_name: 'PreToolUse', session_id: 's', cwd: '/r', tool_name: 'Edit',
      tool_input: { file_path: '/r/priceLabel.ts' } })).status).toBe(204);
    expect(Date.now() - t0).toBeLessThan(1000);
    let s = await (await fetch(base + '/state', { headers: { 'x-ballpark-token': srv.token } })).json();
    expect(s.assignments[0].goal).toBe('Fixing priceLabel.ts');
    release('feature/WEB-42');
    s = await (await fetch(base + '/state', { headers: { 'x-ballpark-token': srv.token } })).json();
    expect(s.assignments[0].goal).toBe('Fixing priceLabel.ts for WEB-42');
  });
});
