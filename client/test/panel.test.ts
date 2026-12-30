import { describe, expect, it } from 'vitest';
import type { Assignment, BallparkState, RosterEntry } from '@bb/shared';
import { scoreboardLines } from '../src/scene/scoreboardLines';
import { formatDuration } from '../src/ui/format';

const roster = [
  { id: 'a', name: 'Willy Adames', number: 27, position: 'SS' },
  { id: 'b', name: 'Jackson Chourio', number: 11, position: 'LF' },
  { id: 'c', name: 'William Contreras', number: 24, position: 'C' },
] as RosterEntry[];

function asg(playerId: string, status: Assignment['status'], label: string): Assignment {
  return { playerId, source: 'watch', sessionId: 's-' + playerId, label, status, lastActivity: '', cwd: '/x',
    startedAt: 0, updatedAt: 0 };
}

describe('formatDuration', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(5 * 60_000 + 7_000)).toBe('5m 07s');
    expect(formatDuration(3_600_000 + 2 * 60_000)).toBe('1h 02m');
    expect(formatDuration(-5)).toBe('0s');
  });
});

describe('scoreboardLines', () => {
  it('shows one line per assignment with number, surname, label and uppercase status, plus counts', () => {
    const state: BallparkState = { roster, unassigned: [{ id: 'u', updatedAt: 0 }], jobs: [],
      assignments: [asg('a', 'working', 'fix login bug'), asg('b', 'waiting', 'review'), asg('c', 'done', 'docs')] };
    const s = scoreboardLines(state, roster, 10);
    expect(s.lines).toEqual(['#27 ADAMES  fix login bug  WORKING', '#11 CHOURIO  review  WAITING',
      '#24 CONTRERAS  docs  DONE']);
    expect(s.counts).toBe('ACTIVE 1  WAITING 1  DONE 1  UNASSIGNED 1');
    expect(s.more).toBe(0);
  });
  it('caps lines, truncates labels and reports the remainder', () => {
    const state: BallparkState = { roster, unassigned: [], jobs: [],
      assignments: [asg('a', 'working', 'x'.repeat(80)), asg('b', 'working', 'y'), asg('c', 'working', 'z')] };
    const s = scoreboardLines(state, roster, 2);
    expect(s.lines).toHaveLength(2);
    expect(s.lines[0]!.length).toBeLessThan(60);
    expect(s.lines[0]).toContain('...');
    const odd = scoreboardLines({ roster, unassigned: [], jobs: [], assignments: [asg('a', 'working', 'café — ok')] }, roster, 5);
    const gary = [{ id: 'z', name: 'Gary Sánchez', number: 99, position: 'C' }] as RosterEntry[];
    const acc = scoreboardLines({ roster: gary, unassigned: [], jobs: [], assignments: [asg('z', 'done', 'x')] }, gary, 5);
    expect(acc.lines[0]).toBe('#99 SANCHEZ  x  DONE');
    expect(odd.lines[0]).toMatch(/^[ -~]+$/);
    const goal = scoreboardLines({ roster, unassigned: [], jobs: [],
      assignments: [{ ...asg('a', 'testing', 'label'), goal: 'Testing cartTotals.ts for ABC-88' }] }, roster, 5);
    expect(goal.lines[0]).toMatch(/^#27 ADAMES  Testing cartTotal.*\.\.\.  TESTING$/);
    const long = [{ id: 'z', name: 'Jacob Misiorowski', number: 32, position: 'P' }] as RosterEntry[];
    const wide = scoreboardLines({ roster: long, unassigned: [], jobs: [], assignments: [asg('z', 'working', 'Working on the price label')] }, long, 5);
    for (const l of [goal.lines[0]!, wide.lines[0]!]) expect(l.length).toBeLessThanOrEqual(41); // the board's width
    expect(s.more).toBe(1);
  });
});
