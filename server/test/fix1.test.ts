import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import type { HookEvent, RosterEntry } from '@bb/shared';
import { loadRoster } from '@bb/shared';
import { initialState, applyHookEvent } from '../src/state';
import { loadState } from '../src/persist';
import { createGitInfo } from '../src/gitInfo';
import { createServer } from '../src/app';
import { HOOK_EVENTS } from '../src/installHook';

const mk = (id: string): RosterEntry => ({ id, name: id, number: 1, position: 'CF', bats: 'R', throws: 'R', speed: false });
const roster = [mk('a'), mk('b')];
const NOW = 1_000_000_000;
const first = { rng: () => 0 };
const ev = (name: string, extra: Partial<HookEvent> = {}): HookEvent => ({ hook_event_name: name, session_id: 's', ...extra });
const run = (evs: HookEvent[]) => evs.reduce((s, e, i) => applyHookEvent(s, e, NOW + i, first), initialState(roster));

describe('F1 fixes (server)', () => {
  it('purpose keeps its letters s and collapses whitespace', () => {
    const s = run([ev('UserPromptSubmit', { prompt: 'fix   the\nsassy  slots issue' })]);
    expect(s.goalMemo!['s']!.purpose).toBe('fix the sassy slots issue');
  });
  it('Windows paths give the file basename', () => {
    const s = run([ev('UserPromptSubmit', { prompt: 'look into the route' }),
      ev('PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'C:\\k\\checkoutRoute.ts' } })]);
    expect(s.assignments[0]!.goal).toBe('Researching checkoutRoute.ts');
  });
  it('PostToolUseFailure ends a foreground test run', () => {
    const bash = { tool_name: 'Bash', tool_use_id: 't', tool_input: { command: 'npm test' } };
    const s = run([ev('PreToolUse', bash), ev('PostToolUseFailure', bash)]);
    expect(s.assignments[0]!.status).toBe('working');
  });
  it('installer subscribes to PostToolUseFailure', () => {
    expect(HOOK_EVENTS).toContain('PostToolUseFailure');
  });
  it('persist drops a malformed goalMemo, keeps a good one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bb-p-'));
    const f = join(dir, 's.json');
    const base = JSON.parse(JSON.stringify(run([ev('UserPromptSubmit', { prompt: 'a long enough prompt' })])));
    const write = (memo: unknown) => { writeFileSync(f, JSON.stringify({ ...base, goalMemo: memo })); return loadState(f, roster); };
    expect(write([]).goalMemo).toBeUndefined();
    expect(write({ s: { purpose: 'x' } }).goalMemo).toBeUndefined();
    expect(write({ s: { tools: [1] } }).goalMemo).toBeUndefined();
    expect(write({ s: { tools: [], purpose: 5 } }).goalMemo).toBeUndefined();
    expect(write({ s: { tools: [{ name: 'Read' }] } }).goalMemo).toEqual({ s: { tools: [{ name: 'Read' }] } });
    expect(Object.keys(write(base.goalMemo).goalMemo!)).toEqual(['s']);
  });
  it('gitInfo: cache capped at 200 (oldest dropped); failures cached 10 s', async () => {
    const run2 = vi.fn(async (a: string[]) => 'br-' + a[1]);
    const g = createGitInfo({ run: run2 });
    for (let i = 0; i < 201; i++) g.branchOf('/d' + i);
    await new Promise((r) => setTimeout(r, 20));
    expect(run2).toHaveBeenCalledTimes(201);
    g.branchOf('/d200');
    expect(run2).toHaveBeenCalledTimes(201);
    expect(g.branchOf('/d0')).toBeUndefined();
    expect(run2).toHaveBeenCalledTimes(202);
    let t = 0;
    const bad = vi.fn(async () => { throw new Error('x'); });
    const h = createGitInfo({ run: bad, now: () => t });
    h.branchOf('/f'); await new Promise((r) => setTimeout(r, 5));
    t = 9_000; h.branchOf('/f'); expect(bad).toHaveBeenCalledTimes(1);
    t = 11_000; h.branchOf('/f'); expect(bad).toHaveBeenCalledTimes(2);
  });
});

describe('goalMemo is never sent to clients', () => {
  let srv: Awaited<ReturnType<typeof createServer>> | undefined;
  afterEach(async () => { await srv?.close(); srv = undefined; });
  it('GET /state and the WS message omit goalMemo', async () => {
    srv = await createServer({ stateFile: join(mkdtempSync(join(tmpdir(), 'bb-w-')), 's.json'),
      roster: loadRoster('brewers2026'), port: 0 });
    const base = `http://127.0.0.1:${srv.port}`;
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws?token=' + srv.token);
    const msgs: string[] = [];
    ws.on('message', (d) => msgs.push(String(d)));
    await new Promise((r) => ws.once('open', r));
    await fetch(base + '/hook', { method: 'POST', body: JSON.stringify({ hook_event_name: 'UserPromptSubmit',
      session_id: 's', prompt: 'a secret-ish long prompt' }) });
    await new Promise((r) => setTimeout(r, 100));
    const st = await (await fetch(base + '/state', { headers: { 'x-ballpark-token': srv.token } })).json();
    expect(st.assignments[0].goal).toBeDefined();
    expect(st.goalMemo).toBeUndefined();
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) { expect(JSON.parse(m).state.goalMemo).toBeUndefined(); }
    ws.close();
  });
});
