import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer as httpServer } from 'node:http';
import { cards } from '@bb/shared';
import type { RosterEntry, HookEvent, Job } from '@bb/shared';
import { initialState, applyHookEvent as applyHook, applyJobEvent, isPlayerFree, sweepStale, STALE_MS } from '../src/state';
// Seating is random in production; these tests expect the first free player.
const applyHookEvent: typeof applyHook = (s, e, now, deps) => applyHook(s, e, now, { rng: () => 0, ...deps });
import { loadState, saveState } from '../src/persist';

const mk = (id: string): RosterEntry =>
  ({ id, name: id, number: 1, position: 'P', bats: 'R', throws: 'R', speed: false });
const roster = [mk('a'), mk('b'), mk('c'), mk('d')];
const NOW = 1_000_000_000;
const ev = (name: string, sid: string, extra: Partial<HookEvent> = {}): HookEvent =>
  ({ hook_event_name: name, session_id: sid, ...extra });
const job = (extra: Partial<Job> = {}): Job => ({
  id: 'j1', playerId: 'a', play: 'research', task: 'look around', cwd: '/x', phase: 'working',
  dugout: [], feed: [], startedAt: NOW, updatedAt: NOW, ...extra,
});
const withJob = (extra: Partial<Job> = {}) =>
  applyJobEvent(initialState(roster), { type: 'created', job: job(extra) }, NOW);
const asg = (s: ReturnType<typeof initialState>, sid: string) => s.assignments.find((a) => a.sessionId === sid);
const item = { id: 'i1', kind: 'question' as const, text: 'which?', createdAt: NOW };

describe('job reducer', () => {
  it('created job assigns its player as manager/working', () => {
    const s = withJob();
    expect(s.jobs).toHaveLength(1);
    expect(asg(s, 'job:j1')).toMatchObject({ playerId: 'a', source: 'manager', status: 'working' });
  });
  it('dugout item -> waiting, answer -> working', () => {
    let s = applyJobEvent(withJob(), { type: 'dugout', id: 'j1', item }, NOW);
    expect(s.jobs[0]!.phase).toBe('waiting');
    expect(asg(s, 'job:j1')!.status).toBe('waiting');
    s = applyJobEvent(s, { type: 'answered', id: 'j1', itemId: 'i1', answer: 'yes' }, NOW);
    expect(s.jobs[0]!.phase).toBe('working');
    expect(s.jobs[0]!.dugout[0]!.answer).toBe('yes');
    expect(asg(s, 'job:j1')!.status).toBe('working');
  });
  it('finished -> done; dismissed frees the player; resumed seats him or someone else', () => {
    let s = applyJobEvent(withJob(), { type: 'finished', id: 'j1', result: 'ok' }, NOW);
    expect(s.jobs[0]).toMatchObject({ phase: 'finished', result: 'ok' });
    expect(asg(s, 'job:j1')!.status).toBe('done');
    s = applyJobEvent(s, { type: 'dismissed', id: 'j1' }, NOW);
    expect(s.jobs[0]!.phase).toBe('resting');
    expect(s.assignments).toHaveLength(0);
    expect(cards(s)).toEqual([]);
    s = applyJobEvent(s, { type: 'resumed', id: 'j1', playerId: 'b' }, NOW);
    expect(s.jobs[0]).toMatchObject({ phase: 'working', playerId: 'b' });
    expect(asg(s, 'job:j1')).toMatchObject({ playerId: 'b', status: 'working' });
  });
  it('a job player leaves testing when the test run ends', () => {
    const tool = (name: string, tool_use_id: string, command: string) =>
      ev(name, 'q', { ballpark_job: 'j1', tool_name: 'Bash', tool_use_id, tool_input: { command } });
    let s = applyHookEvent(withJob(), tool('PreToolUse', 't1', 'npm test'), NOW);
    expect(asg(s, 'job:j1')!.status).toBe('testing');
    s = applyHookEvent(s, tool('PostToolUse', 't1', 'npm test'), NOW);
    expect(asg(s, 'job:j1')!.status).toBe('working');
    // A late async hook never revives a finished player.
    s = applyJobEvent(s, { type: 'finished', id: 'j1', result: 'ok' }, NOW);
    s = applyHookEvent(s, tool('PostToolUse', 't2', 'ls'), NOW);
    expect(asg(s, 'job:j1')!.status).toBe('done');
  });
  it('a finished player that starts another turn is working again', () => {
    let s = applyJobEvent(withJob(), { type: 'finished', id: 'j1', result: 'ok' }, NOW);
    s = applyJobEvent(s, { type: 'working', id: 'j1' }, NOW);
    expect(s.jobs[0]!.phase).toBe('working');
    expect(asg(s, 'job:j1')!.status).toBe('working');
  });
  it('died -> error, but a result that is already there stands', () => {
    const s = applyJobEvent(withJob(), { type: 'died', id: 'j1', error: 'boom' }, NOW);
    expect(s.jobs[0]).toMatchObject({ phase: 'broken', error: 'boom' });
    expect(asg(s, 'job:j1')!.status).toBe('error');
    const done = applyJobEvent(withJob(), { type: 'finished', id: 'j1', result: 'ok' }, NOW);
    expect(applyJobEvent(done, { type: 'died', id: 'j1', error: 'boom' }, NOW).jobs[0]!.phase).toBe('finished');
  });
  it('feed capped at 200', () => {
    let s = withJob();
    for (let i = 0; i < 250; i++) s = applyJobEvent(s, { type: 'feed', id: 'j1', line: 'l' + i }, NOW);
    expect(s.jobs[0]!.feed).toHaveLength(200);
    expect(s.jobs[0]!.feed[199]).toBe('l249');
  });
  it('session and step events are recorded', () => {
    let s = applyJobEvent(withJob(), { type: 'session', id: 'j1', sessionId: 'abc' }, NOW);
    s = applyJobEvent(s, { type: 'step', id: 'j1', step: 'reading' }, NOW);
    expect(s.jobs[0]).toMatchObject({ sessionId: 'abc', step: 'reading' });
  });
  it('tagged PreToolUse updates job player lastActivity and creates no watch player', () => {
    let s = withJob();
    s = applyHookEvent(s, ev('PreToolUse', 'real-sess', { tool_name: 'Grep', ballpark_job: 'j1' }), NOW + 7);
    expect(s.assignments).toHaveLength(1);
    expect(asg(s, 'job:j1')).toMatchObject({ lastActivity: 'Grep', updatedAt: NOW + 7 });
    s = applyHookEvent(s, ev('Stop', 'real-sess', { ballpark_job: 'j1' }), NOW + 8);
    s = applyHookEvent(s, ev('SessionStart', 'real-sess', { ballpark_job: 'j1' }), NOW + 8);
    expect(s.assignments).toHaveLength(1);
    expect(asg(s, 'job:j1')!.status).toBe('working');
  });
  it('manager players are not swept as stale', () => {
    const s = sweepStale(withJob(), NOW + STALE_MS * 3);
    expect(s.assignments).toHaveLength(1);
  });
  it('tagged subagent of a job gets its own child player', () => {
    let s = withJob();
    s = applyHookEvent(s, ev('SubagentStart', 'rs', { ballpark_job: 'j1', agent_id: 'x1', agent_type: 'Explore' }), NOW);
    expect(s.assignments).toHaveLength(2);
    expect(asg(s, 'rs#x1')).toMatchObject({ parentSessionId: 'job:j1', agentType: 'Explore', status: 'working' });
    // His request makes him wait; the lead works on.
    s = applyJobEvent(s, { type: 'dugout', id: 'j1', item: { ...item, helper: 'rs#x1' } }, NOW);
    s = applyHookEvent(s, ev('PreToolUse', 'rs', { ballpark_job: 'j1', agent_id: 'x1', tool_name: 'Bash' }), NOW);
    expect([asg(s, 'job:j1')!.status, asg(s, 'rs#x1')!.status]).toEqual(['working', 'waiting']);
    expect(cards(s)).toMatchObject([{ kind: 'question', helper: true, playerId: asg(s, 'rs#x1')!.playerId }]);
    s = applyJobEvent(s, { type: 'answered', id: 'j1', itemId: 'i1', answer: 'go' }, NOW);
    expect(asg(s, 'rs#x1')!.status).toBe('working');
    // A finished job has no helpers left, also when a stop event got lost.
    s = applyJobEvent(s, { type: 'finished', id: 'j1', result: 'ok' }, NOW);
    expect(s.assignments).toHaveLength(1);
  });
});

describe('subagent players', () => {
  const start = (s: ReturnType<typeof initialState>, sid: string, aid: string, type = 'Explore') =>
    applyHookEvent(s, ev('SubagentStart', sid, { agent_id: aid, agent_type: type }), NOW);
  const parent = () => applyHookEvent(initialState(roster), ev('SessionStart', 'p'), NOW);

  it('SubagentStart creates a child linked to the parent', () => {
    const s = start(parent(), 'p', 'a1');
    expect(s.assignments).toHaveLength(2);
    expect(asg(s, 'p#a1')).toMatchObject({
      source: 'watch', status: 'working', label: 'Explore', parentSessionId: 'p', agentType: 'Explore' });
    expect(asg(s, 'p#a1')!.playerId).not.toBe(asg(s, 'p')!.playerId);
  });
  it('child tool event updates the child, not the parent', () => {
    let s = start(parent(), 'p', 'a1');
    s = applyHookEvent(s, ev('PreToolUse', 'p', { tool_name: 'Read', agent_id: 'a1', agent_type: 'Explore' }), NOW + 9);
    expect(asg(s, 'p#a1')).toMatchObject({ lastActivity: 'Read', updatedAt: NOW + 9 });
    expect(asg(s, 'p')).toMatchObject({ lastActivity: '', status: 'idle', updatedAt: NOW });
  });
  it('first tool event lazily creates the child', () => {
    const s = applyHookEvent(parent(), ev('PostToolUse', 'p', { tool_name: 'Bash', agent_id: 'z', agent_type: 'Plan' }), NOW);
    expect(asg(s, 'p#z')).toMatchObject({ lastActivity: 'Bash', parentSessionId: 'p', agentType: 'Plan' });
  });
  it('SubagentStop frees the child', () => {
    let s = start(parent(), 'p', 'a1');
    s = applyHookEvent(s, ev('SubagentStop', 'p', { agent_id: 'a1' }), NOW);
    expect(s.assignments.map((a) => a.sessionId)).toEqual(['p']);
  });
  it('handing in the report frees the child too: a helper in the foreground sends no SubagentStop', () => {
    let s = start(parent(), 'p', 'a1');
    const hand = (name: string) => ev(name, 'p', { tool_name: 'SubagentHandback', agent_id: 'a1' });
    s = applyHookEvent(s, hand('PreToolUse'), NOW);
    expect(s.assignments).toHaveLength(2);
    s = applyHookEvent(s, hand('PostToolUse'), NOW);
    expect(s.assignments.map((a) => a.sessionId)).toEqual(['p']);
  });
  it('SessionEnd frees parent and children', () => {
    let s = start(start(parent(), 'p', 'a1'), 'p', 'a2');
    s = applyHookEvent(s, ev('SessionEnd', 'p'), NOW);
    expect(s.assignments).toHaveLength(0);
  });
  it('sweeping a stale parent frees its children', () => {
    let s = start(parent(), 'p', 'a1');
    s = { ...s, assignments: s.assignments.map((a) => (a.sessionId === 'p' ? { ...a, updatedAt: NOW - STALE_MS - 1 } : a)) };
    s = sweepStale(s, NOW);
    expect(s.assignments).toHaveLength(0);
  });
  it('three concurrent subagents -> three child players', () => {
    let s = parent();
    for (const id of ['a1', 'a2', 'a3']) s = start(s, 'p', id);
    expect(s.assignments).toHaveLength(4);
    expect(new Set(s.assignments.map((a) => a.playerId)).size).toBe(4);
    expect(s.assignments.filter((a) => a.parentSessionId === 'p')).toHaveLength(3);
  });
  it('children overflow into unassigned when the roster is full, and are dropped on stop', () => {
    let s = parent();
    for (const id of ['a1', 'a2', 'a3', 'a4']) s = start(s, 'p', id);
    expect(s.assignments).toHaveLength(4);
    expect(s.unassigned.map((u) => u.id)).toEqual(['p#a4']);
    s = applyHookEvent(s, ev('SubagentStop', 'p', { agent_id: 'a4' }), NOW);
    expect(s.unassigned).toHaveLength(0);
  });
});

describe('activity text', () => {
  it('tool events store a readable description; Notification stores the message', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 'p'), NOW);
    s = applyHookEvent(s, ev('PreToolUse', 'p', { tool_name: 'Read', tool_input: { file_path: '/a/x.ts' } }), NOW);
    expect(asg(s, 'p')!.lastActivity).toBe('Reading x.ts');
    s = applyHookEvent(s, ev('Notification', 'p', { message: 'needs' + String.fromCharCode(10) + 'you' }), NOW);
    expect(asg(s, 'p')!.lastActivity).toBe('needs you');
  });
});

describe('review fixes', () => {
  const M = String.fromCharCode(0x2022).repeat(3);
  it('Notification text is redacted', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 'p'), NOW);
    s = applyHookEvent(s, ev('Notification', 'p', { message: 'use sk-abcdefgh12345 now' }), NOW);
    expect(asg(s, 'p')!.lastActivity).toBe('use ' + M + ' now');
  });
  it('late tool events after SubagentStop do not revive the child; tombstones are pruned', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 'p'), NOW);
    s = applyHookEvent(s, ev('SubagentStart', 'p', { agent_id: 'a1', agent_type: 'X' }), NOW);
    s = applyHookEvent(s, ev('SubagentStop', 'p', { agent_id: 'a1' }), NOW + 1);
    s = applyHookEvent(s, ev('PostToolUse', 'p', { tool_name: 'Read', agent_id: 'a1' }), NOW + 2);
    expect(s.assignments.map((a) => a.sessionId)).toEqual(['p']);
    s = sweepStale(s, NOW + 61_000);
    expect(s.stoppedChildren).toEqual([]);
  });
  it('SubagentStop for an unknown session does not seat a parent', () => {
    const s = applyHookEvent(initialState(roster), ev('SubagentStop', 'ghost', { agent_id: 'a1' }), NOW);
    expect(s.assignments).toHaveLength(0);
    expect(s.unassigned).toHaveLength(0);
  });
  it('job creation on a busy player is a no-op; on a free player it assigns', () => {
    const busy = applyHookEvent(initialState(roster), ev('SessionStart', 'p'), NOW);
    expect(isPlayerFree(busy, 'a')).toBe(false);
    const same = applyJobEvent(busy, { type: 'created', job: job({ playerId: 'a' }) }, NOW);
    expect(same).toBe(busy);
    expect(isPlayerFree(busy, 'b')).toBe(true);
    const ok = applyJobEvent(busy, { type: 'created', job: job({ playerId: 'b' }) }, NOW);
    expect(ok.jobs).toHaveLength(1);
    expect(asg(ok, 'p')).toBeDefined();
    expect(asg(ok, 'job:j1')!.playerId).toBe('b');
    expect(isPlayerFree(busy, 'nobody')).toBe(false);
  });
});

describe('job persistence', () => {
  it('reload: working jobs broke down, questions and results stay, permission prompts are over', () => {
    let s = withJob({ id: 'r', playerId: 'a' });
    s = applyJobEvent(s, { type: 'created', job: job({ id: 'd', playerId: 'b' }) }, NOW);
    s = applyJobEvent(s, { type: 'dugout', id: 'd', item }, NOW);
    s = applyJobEvent(s, { type: 'created', job: job({ id: 'p', playerId: 'c' }) }, NOW);
    s = applyJobEvent(s, { type: 'dugout', id: 'p', item: { ...item, kind: 'permission' } }, NOW);
    // Saved by an older version.
    s = applyJobEvent(s, { type: 'created', job: job({ id: 'o', playerId: 'd', result: 'ok', phase: 'umpire' as Job['phase'] }) }, NOW);
    const f = join(mkdtempSync(join(tmpdir(), 'bb-jobs-')), 'state.json');
    saveState(f, s);
    const l = loadState(f, roster);
    const byId = (id: string) => l.jobs.find((j) => j.id === id)!;
    expect(byId('r')).toMatchObject({ phase: 'broken', error: 'server restarted' });
    expect(asg(l, 'job:r')!.status).toBe('error');
    expect(byId('p').phase).toBe('broken');
    expect(cards(l).map((c) => [c.jobId, c.kind])).toEqual([['d', 'question'], ['r', 'broke'], ['p', 'broke'], ['o', 'result']]);
    expect(byId('d').phase).toBe('waiting');
    expect(byId('d').dugout).toHaveLength(1);
    expect(asg(l, 'job:d')!.status).toBe('waiting');
    const l2 = applyJobEvent(l, { type: 'answered', id: 'd', itemId: 'i1', answer: 'go' }, NOW);
    expect(l2.jobs.find((j) => j.id === 'd')!.phase).toBe('working');
  });
  it('old state files without jobs load with an empty list', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'bb-jobs-')), 'state.json');
    writeFileSync(f, JSON.stringify({ roster, assignments: [], unassigned: [] }));
    expect(loadState(f, roster).jobs).toEqual([]);
  });
});

describe('hook BALLPARK_JOB', () => {
  it('BALLPARK_JOB env adds ballpark_job to the posted body', async () => {
    let got = '';
    const srv = httpServer((req, rsp) => {
      req.on('data', (d) => (got += d));
      req.on('end', () => { rsp.statusCode = 204; rsp.end(); });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as any).port;
    const hook = resolve(__dirname, '../../hooks/ballpark-hook.mjs');
    await new Promise<void>((res) => {
      const p = spawn('node', [hook], {
        env: { ...process.env, BALLPARK_URL: `http://127.0.0.1:${port}/hook`, BALLPARK_JOB: 'j9' } });
      p.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: 's' }));
      p.on('close', () => res());
    });
    srv.close();
    expect(JSON.parse(got)).toMatchObject({ session_id: 's', ballpark_job: 'j9' });
  });
});
