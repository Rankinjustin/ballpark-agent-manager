import { describe, expect, it } from 'vitest';
import type { Assignment, BallparkState, DugoutItem, Job, RosterEntry, TeamGoal } from '@bb/shared';
import { firstOpenDugoutPlayer, goalWaits, helperBadge, jobActions, jobForPlayer, openDugoutCount, openItems, ownerItems,
  startErrorText, tipPosition }
  from '../src/ui/jobView';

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

describe('jobActions', () => {
  it('running → talk, pull', () => {
    expect(jobActions(job('running'))).toEqual(['talk', 'pull']);
    expect(jobActions(job('starting'))).toEqual(['talk', 'pull']);
  });
  it('dugout → answer, pull', () => expect(jobActions(job('dugout'))).toEqual(['answer', 'pull']));
  it('umpire → safe, out', () => expect(jobActions(job('umpire'))).toEqual(['safe', 'out']));
  it('trainer → resume, pull', () => expect(jobActions(job('trainer'))).toEqual(['resume', 'pull']));
  it('safe and pulled jobs have no actions', () => {
    expect(jobActions(job('safe'))).toEqual([]);
    expect(jobActions(job('pulled'))).toEqual([]);
  });
});

describe('dugout helpers', () => {
  it('openDugoutCount counts unanswered items across jobs', () => {
    const state: BallparkState = { roster, assignments: [], unassigned: [], jobs: [
      job('dugout', { id: 'j1', dugout: [item('1'), item('2', 'yes'), item('3')] }),
      job('dugout', { id: 'j2', playerId: 'b', dugout: [item('4')] }),
      // A stopped job's items are answered __stopped__ by the server; a finished job's leftovers don't count.
      job('safe', { id: 'j3', playerId: 'c', dugout: [item('5')] }),
    ] };
    expect(openDugoutCount(state)).toBe(3);
    expect(openDugoutCount(null)).toBe(0);
    expect(openItems(state.jobs[0]!).map((d) => d.id)).toEqual(['1', '3']);
  });

  it('first open dugout player is the one waiting longest', () => {
    const state: BallparkState = { roster, assignments: [], unassigned: [], jobs: [
      job('dugout', { id: 'j1', playerId: 'a', dugout: [{ ...item('1'), createdAt: 50 }] }),
      job('dugout', { id: 'j2', playerId: 'b', dugout: [{ ...item('2'), createdAt: 10 }] }),
    ] };
    expect(firstOpenDugoutPlayer(state)).toBe('b');
    expect(firstOpenDugoutPlayer({ ...state, jobs: [] })).toBeUndefined();
  });

  it('a goal\'s questions are the manager\'s, permissions the owner\'s, and all are the owner\'s once the manager is down', () => {
    const goal = { id: 'g', phase: 'active', notes: [], lineup: [] } as unknown as TeamGoal;
    const perm: DugoutItem = { ...item('p'), kind: 'permission' };
    const j = job('dugout', { goal: 'g', dugout: [item('q'), perm] });
    const state = (over: Partial<TeamGoal> = {}): BallparkState =>
      ({ roster, assignments: [], unassigned: [], jobs: [j], goal: { ...goal, ...over } });
    expect(ownerItems(state(), j)).toEqual([perm]);
    expect(openDugoutCount(state())).toBe(1);
    expect(ownerItems(state({ phase: 'broken' }), j)).toHaveLength(2);
    expect(openDugoutCount(state({ phase: 'broken' }))).toBe(3);
    expect(goalWaits(goal)).toBeUndefined();
    expect(goalWaits({ ...goal, notes: [{ id: 'n', from: 'manager', text: '?', at: 0, open: true }] })).toBe('Question, Boss?');
  });

  it('jobForPlayer finds the manager job behind a player', () => {
    const j = job('running', { id: 'j9', playerId: 'b' });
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
