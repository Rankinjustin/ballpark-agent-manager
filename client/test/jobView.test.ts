import { describe, expect, it } from 'vitest';
import type { Assignment, BallparkState, DugoutItem, Job, RosterEntry } from '@bb/shared';
import { helperBadge, jobActions, jobForPlayer, openItems, startErrorText, tipPosition } from '../src/ui/jobView';

const roster = [
  { id: 'a', name: 'Willy Adames', number: 27, position: 'SS' },
  { id: 'b', name: 'Jackson Chourio', number: 11, position: 'LF' },
  { id: 'c', name: 'William Contreras', number: 24, position: 'C' },
] as RosterEntry[];

const item = (id: string, answer?: string): DugoutItem =>
  ({ id, kind: 'question', text: 'q?', createdAt: 0, ...(answer === undefined ? {} : { answer }) });

function job(phase: Job['phase'], over: Partial<Job> = {}): Job {
  return { id: 'j1', playerId: 'a', play: 'research', task: 't', cwd: 'C:/x', phase, dugout: [], feed: [],
    startedAt: 0, updatedAt: 0, ...over };
}

function asg(playerId: string, over: Partial<Assignment> = {}): Assignment {
  return { playerId, source: 'watch', sessionId: 's-' + playerId, label: '', status: 'working', lastActivity: '',
    cwd: '', startedAt: 0, updatedAt: 0, ...over };
}

describe('job panel', () => {
  it('offers the controls of the phase', () => {
    expect(jobActions(job('working'))).toEqual(['reply', 'stop']);
    expect(jobActions(job('waiting'))).toEqual(['answer', 'stop']);
    expect(jobActions(job('finished'))).toEqual(['reply', 'dismiss']);
    expect(jobActions(job('broken'))).toEqual(['resume', 'dismiss']);
    expect(jobActions(job('resting'))).toEqual([]);
  });
  it('shows the requests that still need an answer', () => {
    expect(openItems(job('waiting', { dugout: [item('1'), item('2', 'yes'), item('3')] })).map((d) => d.id)).toEqual(['1', '3']);
  });

  it('jobForPlayer finds the manager job behind a player', () => {
    const j = job('working', { id: 'j9', playerId: 'b' });
    const state: BallparkState = { roster, unassigned: [], jobs: [j],
      assignments: [asg('a'), asg('b', { source: 'manager', sessionId: 'job:j9' })] };
    expect(jobForPlayer(state, 'b')).toBe(j);
    expect(jobForPlayer(state, 'a')).toBeUndefined();
    expect(jobForPlayer(state, 'c')).toBeUndefined();
  });
});

describe('helperBadge', () => {
  it('names the parent player and the agent type', () => {
    const state: BallparkState = { roster, unassigned: [], jobs: [], assignments: [
      asg('a', { sessionId: 'sess-1' }),
      asg('b', { sessionId: 'sess-1#ag1', parentSessionId: 'sess-1', agentType: 'Explore' }),
      asg('c', { sessionId: 'job:j1#ag2', parentSessionId: 'job:j1' }),
    ] };
    expect(helperBadge(state, state.assignments[1]!)).toEqual(
      { parentId: 'a', text: 'Helper of #27 Adames · Explore' });
    // Parent not seated (yet): still a helper, without the name.
    expect(helperBadge(state, state.assignments[2]!)).toEqual({ parentId: undefined, text: 'Helper · subagent' });
    expect(helperBadge(state, state.assignments[0]!)).toBeUndefined();
  });
});

describe('startErrorText', () => {
  it('turns a 409 into the bullpen message and passes other errors through', () => {
    expect(startErrorText(409, "Bullpen's full: 6 players working")).toBe("Bullpen's full: 6 players working");
    expect(startErrorText(409, 'player busy')).toBe('player busy');
    expect(startErrorText(409, '')).toBe("Bullpen's full");
    expect(startErrorText(400, 'cwd is not a folder')).toBe('cwd is not a folder');
    expect(startErrorText(500, '')).toBe('Start failed (500)');
  });
});

describe('tipPosition', () => {
  const legend = { left: 14, top: 740, right: 600, bottom: 786 };
  it('sits above the cursor, centred', () => {
    expect(tipPosition(500, 400, 200, 60, 1280, 800, [])).toEqual({ left: 400, top: 324 });
  });
  it('clamps to the viewport edges', () => {
    expect(tipPosition(5, 300, 200, 60, 1280, 800, []).left).toBe(8);
    expect(tipPosition(1275, 300, 200, 60, 1280, 800, []).left).toBe(1072);
    expect(tipPosition(500, 20, 200, 60, 1280, 800, []).top).toBe(36); // no room above: below the cursor
  });
  it('never covers the bottom-left legend', () => {
    const p = tipPosition(200, 790, 200, 60, 1280, 800, [legend]);
    expect(p.top + 60).toBeLessThanOrEqual(legend.top);
    const q = tipPosition(200, 770, 200, 60, 1280, 800, [legend]);
    expect(q.top + 60).toBeLessThanOrEqual(legend.top);
  });
});
