import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cards, loadRoster, withCallUps, type RosterEntry } from '@bb/shared';
import { initialState, applyHookEvent } from '../src/state';
import { loadState, saveState } from '../src/persist';

const roster: RosterEntry[] = [
  { id: 'a', name: 'A', number: 1, position: 'P', bats: 'R', throws: 'R', speed: false },
];
const dir = () => mkdtempSync(join(tmpdir(), 'bb-persist-'));

describe('persist', () => {
  it('round trip', () => {
    const f = join(dir(), 'state.json');
    const s = applyHookEvent(initialState(roster), { hook_event_name: 'SessionStart', session_id: 's' }, 5);
    saveState(f, s);
    expect(loadState(f, roster)).toEqual(s);
  });
  it('missing file gives initialState', () => {
    expect(loadState(join(dir(), 'nope.json'), roster)).toEqual(initialState(roster));
  });
  it('corrupt file gives initialState and renames to state.json.bad', () => {
    const d = dir();
    const f = join(d, 'state.json');
    writeFileSync(f, '{not json');
    const said: string[] = [];
    expect(loadState(f, roster, (t) => said.push(t))).toEqual(initialState(roster));
    expect(said).toEqual([expect.stringContaining(`kept as ${f}.bad`)]);
    expect(existsSync(join(d, 'state.json.bad'))).toBe(true);
    expect(existsSync(f)).toBe(false);
  });
  it('drops assignments with bad timestamps, and of players who left when nobody is free', () => {
    const f = join(dir(), 'state.json');
    const mkA = (playerId: string, sessionId: string, startedAt: any, updatedAt: any) =>
      ({ playerId, source: 'watch', sessionId, label: '', status: 'idle', lastActivity: '', cwd: '', startedAt, updatedAt });
    writeFileSync(f, JSON.stringify({
      roster, unassigned: [],
      assignments: [mkA('a', 's1', 1, 2), mkA('gone', 's2', 1, 2), mkA('a', 's3', null, 2), mkA('a', 's4', 1, 'x')],
    }));
    const s = loadState(f, roster);
    expect(s.assignments.map((a) => a.sessionId)).toEqual(['s1']);
  });
  it('another roster takes over every session, job and card', () => {
    const f = join(dir(), 'state.json');
    const [p, q, r, h] = loadRoster('brewers2026').map((x) => x.id);
    const at = (playerId: string, sessionId: string, more = {}) => ({ playerId, source: 'watch', sessionId, label: '', status: 'done',
      lastActivity: '', cwd: '/r', startedAt: 1, updatedAt: 2, ...more });
    writeFileSync(f, JSON.stringify({ roster: [], unassigned: [],
      jobs: [{ id: 'j1', playerId: q, play: 'free', task: 't', cwd: '/r', phase: 'finished', dugout: [], feed: [], result: 'ok', startedAt: 1, updatedAt: 2 }],
      assignments: [at(p!, 's1'), at(q!, 'job:j1', { source: 'manager' }), at(r!, 's2'), at(h!, 'job:j1#h', { parentSessionId: 'job:j1' })],
      terminals: { s2: { queue: [], wakes: 0, updatedAt: 2, asks: [], waiting: false, reply: { text: 'hi', at: 2, shown: true } } } }));
    const other = withCallUps(loadRoster('fictional'));
    const s = loadState(f, other);
    expect(s.assignments.map((a) => a.sessionId)).toEqual(['s1', 'job:j1', 's2']);
    const ids = s.assignments.map((a) => a.playerId);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => other.some((x) => x.id === id && !x.callUp))).toBe(true);
    expect(cards(s).map((c) => [c.kind, c.playerId])).toEqual([['result', ids[1]], ['result', ids[2]]]);
  });
  it('a state saved with a goal and its lineup loads without the goal and keeps its jobs', () => {
    const f = join(dir(), 'state.json');
    const job = { id: 'j1', playerId: 'a', play: 'free', task: 't', cwd: '/r', goal: 'g', phase: 'umpire', dugout: [], feed: [],
      result: 'done', startedAt: 1, updatedAt: 2 };
    writeFileSync(f, JSON.stringify({ roster, unassigned: [], jobs: [job],
      assignments: [{ playerId: 'a', source: 'manager', sessionId: 'job:j1', label: 't', status: 'done', lastActivity: '', cwd: '/r',
        startedAt: 1, updatedAt: 2 }],
      goal: { id: 'g', managerId: 'm', phase: 'active', text: 'x', cwd: '/r', busy: true, lineup: [{ key: 'k', jobId: 'j1' }], notes: [], queue: [] } }));
    const s = loadState(f, roster);
    expect(s).not.toHaveProperty('goal');
    expect(s.jobs).toMatchObject([{ id: 'j1', phase: 'finished', result: 'done' }]);
    expect(s.assignments).toHaveLength(1);
  });
});
