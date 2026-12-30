import { describe, it, expect } from 'vitest';
import type { BallparkState, HookEvent, RosterEntry } from '@bb/shared';
import { loadRoster } from '@bb/shared';
import { initialState, applyHookEvent, refreshGoals, type HookDeps } from '../src/state';

const mk = (id: string, position: RosterEntry['position'] = 'CF'): RosterEntry =>
  ({ id, name: id, number: 1, position, bats: 'R', throws: 'R', speed: false });
const NOW = 1_000_000_000;
const ev = (name: string, sid: string, extra: Partial<HookEvent> = {}): HookEvent =>
  ({ hook_event_name: name, session_id: sid, ...extra });
const roster = ['a', 'b', 'c', 'd'].map((i) => mk(i));
const first: HookDeps = { rng: () => 0 };
const run = (s: BallparkState, evs: HookEvent[], deps: HookDeps = first) =>
  evs.reduce((st, e, i) => applyHookEvent(st, e, NOW + i, deps), s);
const asg = (s: BallparkState, key: string) => s.assignments.find((a) => a.sessionId === key)!;

describe('fair picks', () => {
  it('seats on the free player the rng picks, never a taken one', () => {
    let s = initialState(roster);
    s = applyHookEvent(s, ev('SessionStart', 's1'), NOW, { rng: () => 0.99 });
    expect(s.assignments[0]!.playerId).toBe('d');
    s = applyHookEvent(s, ev('SessionStart', 's2'), NOW, { rng: () => 0.99 });
    expect(s.assignments[1]!.playerId).toBe('c');
    s = applyHookEvent(s, ev('SessionStart', 's3'), NOW, { rng: () => 0 });
    expect(s.assignments[2]!.playerId).toBe('a');
  });
  it('real roster, seeded rng, 200 empty-field seatings: pitcher share is 0.35-0.60', () => {
    const real = loadRoster('brewers2026');
    let seed = 12345;
    const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    let pitchers = 0;
    for (let i = 0; i < 200; i++) {
      const s = applyHookEvent(initialState(real), ev('SessionStart', 's' + i), NOW, { rng });
      if (real.find((r) => r.id === s.assignments[0]!.playerId)!.position === 'P') pitchers++;
    }
    expect(pitchers / 200).toBeGreaterThan(0.35);
    expect(pitchers / 200).toBeLessThan(0.6);
  });
  it('subagent children are seated by the rng too', () => {
    let s = run(initialState(roster), [ev('SessionStart', 'p')]);
    s = applyHookEvent(s, ev('SubagentStart', 'p', { agent_id: 'x', agent_type: 'Explore' }), NOW, { rng: () => 0.99 });
    expect(asg(s, 'p#x').playerId).toBe('d');
  });
});

describe('testing status', () => {
  const bash = (cmd: string, id: string, extra: Record<string, unknown> = {}) =>
    ({ tool_name: 'Bash', tool_use_id: id, tool_input: { command: cmd, ...extra } });
  it('PreToolUse test runner sets testing; its PostToolUse returns to working', () => {
    let s = run(initialState(roster), [ev('SessionStart', 's'),
      ev('PreToolUse', 's', bash('python scripts/test_all.py tests/pricing', 't1'))]);
    expect(asg(s, 's')).toMatchObject({ status: 'testing', lastActivity: 'Running tests: pricing' });
    s = applyHookEvent(s, ev('PostToolUse', 's', bash('x', 't1')), NOW + 9, first);
    expect(asg(s, 's').status).toBe('working');
  });
  it('a non-test Bash stays working', () => {
    const s = run(initialState(roster), [ev('PreToolUse', 's', bash('ls', 't1'))]);
    expect(asg(s, 's').status).toBe('working');
  });
  it('another tool finishing does not end a foreground test run (different tool_use_id)', () => {
    let s = run(initialState(roster), [ev('PreToolUse', 's', bash('npm test', 't1'))]);
    s = applyHookEvent(s, ev('PostToolUse', 's', { tool_name: 'Read', tool_use_id: 'other' }), NOW + 5, first);
    expect(asg(s, 's').status).toBe('testing');
  });
  it('background run: Post keeps testing until Stop', () => {
    let s = run(initialState(roster), [ev('PreToolUse', 's', bash('pytest', 't1', { run_in_background: true }))]);
    s = applyHookEvent(s, ev('PostToolUse', 's', bash('pytest', 't1', { run_in_background: true })), NOW + 5, first);
    expect(asg(s, 's').status).toBe('testing');
    s = applyHookEvent(s, ev('PreToolUse', 's', { tool_name: 'Read', tool_use_id: 'r' }), NOW + 6, first);
    expect(asg(s, 's').status).toBe('testing');
    s = applyHookEvent(s, ev('Stop', 's'), NOW + 7, first);
    expect(asg(s, 's').status).toBe('done');
    s = applyHookEvent(s, ev('PreToolUse', 's', { tool_name: 'Read' }), NOW + 8, first);
    expect(asg(s, 's').status).toBe('working');
  });
  it('background run: still going when the turn ends, he keeps testing', () => {
    let s = run(initialState(roster), [ev('PreToolUse', 's', bash('pytest', 't1', { run_in_background: true }))]);
    s = applyHookEvent(s, ev('Stop', 's', { background: 'Run pytest' }), NOW + 5, first);
    expect(asg(s, 's').status).toBe('testing');
  });
  it('background run: an Edit or Write ends testing', () => {
    for (const tool of ['Edit', 'Write']) {
      let s = run(initialState(roster), [ev('PreToolUse', 's', bash('vitest', 't1', { run_in_background: true }))]);
      s = applyHookEvent(s, ev('PreToolUse', 's', { tool_name: tool, tool_input: { file_path: '/a/b.ts' } }), NOW + 5, first);
      expect(asg(s, 's').status).toBe('working');
    }
  });
  it('applies to subagent children; SubagentStop removes them and their memo', () => {
    let s = run(initialState(roster), [ev('SessionStart', 'p'),
      ev('PreToolUse', 'p', { ...bash('python x/test_all.py tests/a', 't1', { run_in_background: true }),
        agent_id: 'h', agent_type: 'test-runner' })]);
    expect(asg(s, 'p#h').status).toBe('testing');
    expect(asg(s, 'p').status).toBe('idle');
    s = applyHookEvent(s, ev('PostToolUse', 'p', { ...bash('x', 't1'), agent_id: 'h', agent_type: 'test-runner' }),
      NOW + 5, first);
    expect(asg(s, 'p#h').status).toBe('testing');
    s = applyHookEvent(s, ev('SubagentStop', 'p', { agent_id: 'h' }), NOW + 6, first);
    expect(s.assignments.some((a) => a.sessionId === 'p#h')).toBe(false);
    expect(s.goalMemo?.['p#h']).toBeUndefined();
  });
});

describe('goal sentences', () => {
  const tool = (name: string, input: Record<string, unknown>, extra: Partial<HookEvent> = {}) =>
    ev('PreToolUse', 's', { tool_name: name, tool_input: input, ...extra });
  it('prompt /fix ABC-123 + Grep/Read of a file', () => {
    const s = run(initialState(roster), [
      ev('UserPromptSubmit', 's', { prompt: '/fix ABC-123' }),
      tool('Grep', { pattern: 'x', path: 'C:/k/checkoutRoute.ts' }),
      tool('Read', { file_path: 'C:/k/checkoutRoute.ts' })]);
    expect(asg(s, 's').goal).toBe('Researching checkoutRoute.ts for ABC-123');
  });
  it('ticket from the branch, injected lookup', () => {
    const deps: HookDeps = { ...first, branchOf: (cwd) => (cwd === '/r' ? 'feature/WEB-42' : undefined) };
    const s = run(initialState(roster), [
      ev('UserPromptSubmit', 's', { prompt: 'fix the span label', cwd: '/r' }),
      tool('Edit', { file_path: '/r/priceLabel.ts' }, { cwd: '/r' })], deps);
    expect(asg(s, 's').goal).toBe('Fixing priceLabel.ts for WEB-42');
  });
  it('no ticket and a build prompt: Building', () => {
    const s = run(initialState(roster), [
      ev('UserPromptSubmit', 's', { prompt: 'add a dark mode toggle' }), tool('Edit', { file_path: '/a/App.tsx' })]);
    expect(asg(s, 's').goal).toBe('Building App.tsx');
  });
  it('affirmations and short prompts do not replace the purpose', () => {
    const s = run(initialState(roster), [
      ev('UserPromptSubmit', 's', { prompt: 'fix the checkout route ABC-77' }),
      ev('UserPromptSubmit', 's', { prompt: 'yes' }), ev('UserPromptSubmit', 's', { prompt: 'go ahead' })]);
    expect(asg(s, 's').goal).toBe('Working on fix the checkout route for ABC-77');
    expect(asg(s, 's').label).toBe('go ahead');
  });
  it('a new meaningful prompt resets the tool history', () => {
    const s = run(initialState(roster), [
      ev('UserPromptSubmit', 's', { prompt: 'first long request here' }), tool('Read', { file_path: '/a/old.ts' }),
      ev('UserPromptSubmit', 's', { prompt: 'second long request there' })]);
    expect(asg(s, 's').goal).not.toContain('old.ts');
  });
  it('plan mode via permission_mode', () => {
    const s = run(initialState(roster), [
      ev('UserPromptSubmit', 's', { prompt: 'rework the roster', permission_mode: 'plan' }),
      tool('Read', { file_path: '/a/r.ts' }, { permission_mode: 'plan' })]);
    expect(asg(s, 's').goal).toBe('Planning r.ts');
  });
  it('Agent tool: coordinating, and the description is queued for the child', () => {
    let s = run(initialState(roster), [
      ev('UserPromptSubmit', 'p', { prompt: 'sort out ABC-5 now' }),
      ev('PreToolUse', 'p', { tool_name: 'Agent', tool_input: { description: 'Find the baseline bug', subagent_type: 'Explore' } }),
      ev('PreToolUse', 'p', { tool_name: 'Agent', tool_input: { description: 'Review the diff', subagent_type: 'code-reviewer' } })]);
    expect(asg(s, 'p').goal).toMatch(/^Coordinating helpers on .* for ABC-5$/);
    // pops the oldest whose subagent_type matches, else the oldest
    s = applyHookEvent(s, ev('SubagentStart', 'p', { agent_id: 'r', agent_type: 'code-reviewer' }), NOW + 10, first);
    expect(s.goalMemo!['p#r']!.purpose).toBe('Review the diff');
    expect(asg(s, 'p#r').goal).toMatch(/^Reviewing /);
    s = applyHookEvent(s, ev('SubagentStart', 'p', { agent_id: 'o', agent_type: 'general' }), NOW + 11, first);
    expect(s.goalMemo!['p#o']!.purpose).toBe('Find the baseline bug');
    expect(s.goalMemo!['p']!.pending).toEqual([]);
  });
  it('a child with a ticketed description and file touches', () => {
    let s = run(initialState(roster), [ev('PreToolUse', 'p', { tool_name: 'Agent',
      tool_input: { description: 'Trace ABC-88 totals', subagent_type: 'Explore' } })]);
    s = run(s, [ev('SubagentStart', 'p', { agent_id: 'x', agent_type: 'Explore' }),
      ev('PreToolUse', 'p', { tool_name: 'Read', tool_input: { file_path: '/k/cartTotals.ts' },
        agent_id: 'x', agent_type: 'Explore' })]);
    expect(asg(s, 'p#x').goal).toBe('Researching cartTotals.ts for ABC-88');
  });
  it('refreshGoals applies a branch that arrived after the event', () => {
    let s = run(initialState(roster), [ev('UserPromptSubmit', 's', { prompt: 'fix the label', cwd: '/r' }),
      tool('Edit', { file_path: '/r/a.ts' }, { cwd: '/r' })]);
    expect(asg(s, 's').goal).toBe('Fixing a.ts');
    s = refreshGoals(s, (cwd) => (cwd === '/r' ? 'x/ABC-3' : undefined));
    expect(asg(s, 's').goal).toBe('Fixing a.ts for ABC-3');
  });
  it('is redacted and at most 90 chars; memo is pruned with the session', () => {
    let s = run(initialState(roster), [ev('UserPromptSubmit', 's', { prompt: 'use --token=abcdef123456 to log in' }),
      tool('Read', { file_path: '/a/' + 'z'.repeat(150) + '.ts' })]);
    expect(asg(s, 's').goal!.length).toBeLessThanOrEqual(90);
    expect(JSON.stringify([s.goalMemo, asg(s, 's').goal])).not.toContain('abcdef123456');
    s = applyHookEvent(s, ev('SessionEnd', 's'), NOW + 20, first);
    expect(s.goalMemo?.['s']).toBeUndefined();
  });
});
