import { describe, it, expect } from 'vitest';
import type { RosterEntry, HookEvent } from '@bb/shared';
import { initialState, applyHookEvent, sweepStale, STALE_MS } from '../src/state';

const mk = (id: string): RosterEntry =>
  ({ id, name: id, number: 1, position: 'P', bats: 'R', throws: 'R', speed: false });
const roster = [mk('a'), mk('b')];
const ev = (name: string, sid: string, extra: Partial<HookEvent> = {}): HookEvent =>
  ({ hook_event_name: name, session_id: sid, ...extra });
const NOW = 1_000_000_000;

describe('state reducer', () => {
  it('SessionStart assigns a free player (rng 0 = first free)', () => {
    let s = initialState(roster);
    s = applyHookEvent(s, ev('SessionStart', 's1', { cwd: '/x' }), NOW, { rng: () => 0 });
    s = applyHookEvent(s, ev('SessionStart', 's2'), NOW, { rng: () => 0 });
    expect(s.assignments[0]).toMatchObject({ playerId: 'a', sessionId: 's1', status: 'idle', cwd: '/x', source: 'watch' });
    expect(s.assignments[1]!.playerId).toBe('b');
  });
  it('call-ups come in only when every regular is taken', () => {
    let s = initialState([{ ...mk('up1'), callUp: true }, { ...mk('up2'), callUp: true }, ...roster]);
    for (const id of ['s1', 's2', 's3']) s = applyHookEvent(s, ev('SessionStart', id), NOW, { rng: () => 0 });
    expect(s.assignments.map((a) => a.playerId)).toEqual(['a', 'b', 'up1']);
    // In their order, whatever the draw.
    expect(applyHookEvent(s, ev('SessionStart', 's9'), NOW, { rng: () => 0.99 }).assignments.at(-1)!.playerId).toBe('up2');
    s = applyHookEvent(s, ev('SessionEnd', 's1'), NOW);
    s = applyHookEvent(s, ev('SessionEnd', 's3'), NOW);
    s = applyHookEvent(s, ev('SessionStart', 's4'), NOW, { rng: () => 0 });
    expect(s.assignments.map((a) => a.playerId)).toEqual(['b', 'a']);
  });
  it('prompt sets working and truncated label', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('UserPromptSubmit', 's1', { prompt: 'x'.repeat(100) }), NOW);
    expect(s.assignments[0]!.status).toBe('working');
    expect(s.assignments[0]!.label.length).toBe(80);
  });
  it('PreToolUse sets working and lastActivity', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('PreToolUse', 's1', { tool_name: 'Bash' }), NOW + 5);
    expect(s.assignments[0]).toMatchObject({ status: 'working', lastActivity: 'Bash', updatedAt: NOW + 5 });
  });
  it('Notification sets waiting', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('Notification', 's1', { message: 'need input' }), NOW);
    expect(s.assignments[0]).toMatchObject({ status: 'waiting', lastActivity: 'need input' });
  });
  it('Stop sets done', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('Stop', 's1'), NOW);
    expect(s.assignments[0]!.status).toBe('done');
  });
  it('SessionEnd frees the player', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('SessionEnd', 's1'), NOW);
    expect(s.assignments).toHaveLength(0);
  });
  it('late-joined session is auto-assigned', () => {
    const s = applyHookEvent(initialState(roster), ev('PreToolUse', 'zz', { tool_name: 'Read' }), NOW, { rng: () => 0 });
    expect(s.assignments[0]).toMatchObject({ playerId: 'a', sessionId: 'zz', status: 'working' });
  });
  it('more sessions than players go to unassigned', () => {
    let s = initialState(roster);
    for (const id of ['1', '2', '3']) s = applyHookEvent(s, ev('SessionStart', id), NOW);
    expect(s.unassigned).toEqual([{ id: '3', updatedAt: NOW }]);
    s = applyHookEvent(s, ev('SessionEnd', '3'), NOW);
    expect(s.unassigned).toHaveLength(0);
  });
  it('unassigned session gets a player once one frees up', () => {
    let s = initialState([mk('a')]);
    s = applyHookEvent(s, ev('SessionStart', 'A'), NOW);
    s = applyHookEvent(s, ev('SessionStart', 'B'), NOW);
    s = applyHookEvent(s, ev('SessionEnd', 'A'), NOW);
    s = applyHookEvent(s, ev('PreToolUse', 'B', { tool_name: 'Bash' }), NOW + 1);
    expect(s.assignments.map((a) => [a.sessionId, a.playerId])).toEqual([['B', 'a']]);
    expect(s.unassigned).toEqual([]);
  });
  it('repeat events for an unassigned id do not duplicate it and refresh updatedAt', () => {
    let s = initialState([mk('a')]);
    s = applyHookEvent(s, ev('SessionStart', 'A'), NOW);
    s = applyHookEvent(s, ev('SessionStart', 'B'), NOW);
    s = applyHookEvent(s, ev('Stop', 'B'), NOW + 7);
    expect(s.unassigned).toEqual([{ id: 'B', updatedAt: NOW + 7 }]);
  });
  it('sweepStale drops stale unassigned and keeps fresh ones', () => {
    let s = initialState([mk('a')]);
    s = applyHookEvent(s, ev('SessionStart', 'A'), NOW);
    s = applyHookEvent(s, ev('SessionStart', 'old'), NOW - STALE_MS - 1);
    s = applyHookEvent(s, ev('SessionStart', 'new'), NOW - STALE_MS + 1000);
    s = sweepStale(s, NOW);
    expect(s.unassigned.map((u) => u.id)).toEqual(['new']);
  });
  it('sweepStale frees players idle past 30 min', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 'old'), NOW - STALE_MS - 1);
    s = applyHookEvent(s, ev('SessionStart', 'new'), NOW - STALE_MS + 1000);
    s = sweepStale(s, NOW);
    expect(s.assignments.map((a) => a.sessionId)).toEqual(['new']);
  });
  it('applyHookEvent does not mutate its input', () => {
    const s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    const snap = JSON.stringify(s);
    applyHookEvent(s, ev('Stop', 's1'), NOW + 1);
    applyHookEvent(s, ev('SessionEnd', 's1'), NOW + 1);
    applyHookEvent(s, ev('SessionStart', 's2'), NOW + 1);
    expect(JSON.stringify(s)).toBe(snap);
  });
  it('PostToolUse after a permission Notification returns to working', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('PreToolUse', 's1', { tool_name: 'Bash' }), NOW + 1);
    s = applyHookEvent(s, ev('Notification', 's1', { message: 'Claude needs your permission to use Bash' }), NOW + 2);
    expect(s.assignments[0]!.status).toBe('waiting');
    s = applyHookEvent(s, ev('PostToolUse', 's1', { tool_name: 'Bash' }), NOW + 3);
    expect(s.assignments[0]).toMatchObject({ status: 'working', lastActivity: 'Bash' });
  });
  it('idle-prompt Notification keeps done (notification_type)', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('Stop', 's1'), NOW + 1);
    s = applyHookEvent(s, ev('Notification', 's1', { notification_type: 'idle_prompt', message: 'x' }), NOW + 2);
    expect(s.assignments[0]!.status).toBe('done');
  });
  it('idle-prompt Notification keeps done (message)', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('Stop', 's1'), NOW + 1);
    s = applyHookEvent(s, ev('Notification', 's1', { message: 'Claude is waiting for your input' }), NOW + 2);
    expect(s.assignments[0]!.status).toBe('done');
  });
  it('permission Notification after done still sets waiting', () => {
    let s = applyHookEvent(initialState(roster), ev('SessionStart', 's1'), NOW);
    s = applyHookEvent(s, ev('Stop', 's1'), NOW + 1);
    s = applyHookEvent(s, ev('Notification', 's1', { message: 'Claude needs your permission to use Bash' }), NOW + 2);
    expect(s.assignments[0]!.status).toBe('waiting');
  });
});
