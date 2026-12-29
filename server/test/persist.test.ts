import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RosterEntry } from '@bb/shared';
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
    expect(loadState(f, roster)).toEqual(initialState(roster));
    expect(existsSync(join(d, 'state.json.bad'))).toBe(true);
    expect(existsSync(f)).toBe(false);
  });
  it('drops assignments for players not in the roster or with bad timestamps', () => {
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
