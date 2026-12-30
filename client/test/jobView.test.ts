import { describe, expect, it } from 'vitest';
import { cards, type Assignment, type BallparkState, type Job, type RosterEntry, type Terminal } from '@bb/shared';
import { cardHead, deliveryNote, earlierWork, helperBadge, issueRows, workByProject, startErrorText, tipPosition } from '../src/ui/jobView';

const roster = [
  { id: 'a', name: 'Willy Adames', number: 27, position: 'SS' },
  { id: 'b', name: 'Jackson Chourio', number: 11, position: 'LF' },
  { id: 'c', name: 'William Contreras', number: 24, position: 'C' },
] as RosterEntry[];

function job(phase: Job['phase'], over: Partial<Job> = {}): Job {
  return { id: 'j1', playerId: 'a', play: 'research', task: 't', cwd: 'C:/x', phase, dugout: [], feed: [],
    startedAt: 0, updatedAt: 0, ...over };
}

function asg(playerId: string, over: Partial<Assignment> = {}): Assignment {
  return { playerId, source: 'watch', sessionId: 's-' + playerId, label: '', status: 'working', lastActivity: '',
    cwd: '', startedAt: 0, updatedAt: 0, ...over };
}

describe('earlierWork', () => {
  it('lists what can go on once each, and nothing that is open in a terminal', () => {
    const t = (over: Partial<Terminal>): Terminal => ({ asks: [], queue: [], wakes: 0, updatedAt: 0, title: 'x', cwd: '/w/app', ended: true, ...over });
    const state = { jobs: [job('resting', { id: '1', sessionId: 's1', updatedAt: 5 }), job('resting', { id: '2', sessionId: 's2', updatedAt: 9 }),
      job('finished', { id: '3', sessionId: 's3' }), job('resting', { id: '4', updatedAt: 9 })],
    terminals: { s1: t({ updatedAt: 6 }), s2: t({ ended: false }), s3: t({}), s4: t({ title: 'fix it', updatedAt: 7 }), s5: t({ title: undefined }) } };
    const copy = { root: '/c', branch: 'b', repo: '/r' };
    expect(earlierWork({ jobs: [job('resting', { id: '5', copy }), job('resting', { id: '6' })] }).map((w) => w.key)).toEqual(['job:5']);
    expect(earlierWork(state)).toEqual([{ key: 's4', title: 'fix it', folder: 'app', at: 7 }, { key: 'job:1', title: 't', folder: 'x', at: 5 }]);
  });
  it('groups work by project: a copy by its project, a folder by the closest project around it', () => {
    const projects = [{ id: 'p', name: 'Shop', folder: 'C:\\work\\shop' }, { id: 'q', name: 'Admin', folder: 'c:/work/shop/admin/' }];
    const state = { projects, terminals: {}, jobs: [job('working', { id: '1', projectId: 'p', cwd: '/copies/shop-1' }), job('resting', { id: '2', sessionId: 's', cwd: '/copies/shop-2', projectId: 'p' })],
      assignments: [asg('a', { sessionId: 'job:1', cwd: '/copies/shop-1' }), asg('b', { cwd: 'C:\\Work\\shop\\admin\\src' }), asg('c', { cwd: 'C:\\work\\shopping' }),
        asg('d', { parentSessionId: 'job:1' })] };
    expect(workByProject(state).map((g) => [g.project?.name, g.live.map((x) => x.playerId), g.earlier.map((x) => x.key)]))
      .toEqual([['Shop', ['a'], ['job:2']], ['Admin', ['b'], []], [undefined, ['c'], []]]);
  });
});

describe('issueRows', () => {
  it("lists a project's open issues oldest first, and a closed one only while it has a player", () => {
    const issue = (number: number, over = {}) => ({ repo: 'acme/shop', number, title: 't', at: number, ...over });
    const issues = [issue(5), issue(1, { jobId: 'w' }), issue(2, { jobId: 'gone' }), issue(3, { jobId: 'gone', off: true }),
      issue(4, { jobId: 'f', off: true }), issue(7, { jobId: 'p', pr: 9 }), issue(8, { jobId: 'n' }), issue(6, { repo: 'acme/other' })];
    const rows = issueRows({ issues, jobs: [job('waiting', { id: 'w' }), job('finished', { id: 'f' }), job('finished', { id: 'p', pr: 9 }), job('resting', { id: 'n', out: { state: 'failed', text: 'refused' } })] },
      { id: 'p', name: 'Shop', folder: '/w', github: { repo: 'Acme/shop' } });
    expect(rows.map((r) => [r.issue.number, r.status + (r.why ?? ''), r.again]))
      .toEqual([[1, 'waiting for you', false], [2, 'dismissed', true], [4, 'result on his card', false], [5, 'waiting its turn', false],
        [7, 'pull request open', false], [8, 'dismissedrefused', true]]);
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

describe('cards of terminals', () => {
  const terminal = (over: Partial<Terminal> = {}): Terminal => ({ waiting: true, asks: [], queue: [], wakes: 0, updatedAt: 0, ...over });
  it('name the player, the folder and the helper who asks', () => {
    const state: BallparkState = { roster, unassigned: [], jobs: [job('finished', { result: 'ok', cwd: '/home/me/shop/' })],
      assignments: [asg('a', { sessionId: 'job:j1' }), asg('b', { sessionId: 's1', cwd: 'C:\\work\\app', label: 'fix it' }),
        asg('c', { sessionId: 's1#h', parentSessionId: 's1', agentType: 'Explore' })],
      terminals: { s1: terminal({ asks: [{ id: 'x', kind: 'permission', text: 'rm x', at: 5, helper: 's1#h' }] }),
        full: terminal({ reply: { text: 'done', at: 9, shown: true } }) } };
    expect(cards(state).map((c) => cardHead(state, c))).toEqual([
      { who: '#24 Contreras', where: 'app · terminal', what: 'fix it', helper: 'Helper of #11 Chourio · Explore' },
      { who: '#27 Adames', where: 'shop', what: 't' },
      { who: 'No player free', where: 'terminal', what: '' }]);
  });
  it('say why a message has to wait', () => {
    expect(deliveryNote(terminal())).toBe('');
    expect(deliveryNote(terminal({ waiting: false }))).toMatch(/end of its next turn/);
    expect(deliveryNote(terminal({ wakes: 8 }))).toMatch(/Type something in that terminal/);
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
