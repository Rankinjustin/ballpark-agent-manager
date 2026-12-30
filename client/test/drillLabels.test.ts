import { describe, expect, it } from 'vitest';
import { activityLine, drillLabel, statusText } from '../src/scene/drillLabels';
import type { Target } from '../src/scene/layout';

const ALL: Target[] = ['longToss', 'partnerCatch', 'pitcherStretch', 'pitcherFielding', 'shagFlies', 'bullpen',
  'grounders', 'doublePlay', 'flyBalls', 'baserunning', 'blocking', 'framing', 'battingPractice', 'cage', 'dugout'];

describe('drillLabel', () => {
  it('names every drill and station in plain English', () => {
    expect(drillLabel('longToss')).toBe('Long toss');
    expect(drillLabel('partnerCatch')).toBe('Playing catch');
    expect(drillLabel('pitcherStretch')).toBe('Stretching');
    expect(drillLabel('pitcherFielding')).toBe('Pitcher fielding practice');
    expect(drillLabel('shagFlies')).toBe('Shagging fly balls');
    expect(drillLabel('flyBalls')).toBe('Fly ball practice');
    expect(drillLabel('grounders')).toBe('Taking grounders');
    expect(drillLabel('doublePlay')).toBe('Turning double plays');
    expect(drillLabel('baserunning')).toBe('Running the bases');
    expect(drillLabel('blocking')).toBe('Blocking drill');
    expect(drillLabel('framing')).toBe('Framing pitches');
    expect(drillLabel('battingPractice')).toBe('Tee work');
    expect(drillLabel('cage')).toBe('Batting practice (testing)');
    expect(drillLabel('bullpen')).toBe('Bullpen session (testing)');
    expect(drillLabel('dugout')).toBe('In the dugout');
    for (const d of ALL) expect(drillLabel(d).length, d).toBeGreaterThan(3);
  });

  it('activity line joins drill and activity and stays short', () => {
    expect(activityLine('grounders', 'Editing state.ts')).toBe('⚾ Taking grounders · Editing state.ts');
    expect(activityLine('dugout', '')).toBe('⚾ In the dugout');
    const long = activityLine('pitcherFielding', 'Running npm test -w client with a very long command line here');
    expect(Array.from(long).length).toBeLessThanOrEqual(60);
    expect(long.endsWith('…')).toBe(true);
    expect(activityLine('cage', '  Bash \n  npm  test ')).toBe('⚾ Batting practice (testing) · Bash npm test');
  });
});

describe('statusText', () => {
  const a = (over: Record<string, unknown>) => ({ status: 'working' as const, lastActivity: 'Editing state.ts',
    label: 'my job', ...over });
  it('shows the goal sentence first, then what he is doing now, then the job label', () => {
    expect(statusText(a({ goal: 'Researching cartTotals.ts for ABC-88' })))
      .toBe('Researching cartTotals.ts for ABC-88');
    expect(statusText(a({}))).toBe('Editing state.ts');
    expect(statusText(a({ goal: '  ', lastActivity: '' }))).toBe('my job');
    expect(statusText(undefined)).toBe('');
  });
  it('testing players read "Testing ..."', () => {
    expect(statusText(a({ status: 'testing', goal: 'Testing client for ABC-88' }))).toBe('Testing client for ABC-88');
    expect(statusText(a({ status: 'testing', goal: 'Fixing layout.ts' }))).toBe('Testing ... Fixing layout.ts');
    expect(statusText(a({ status: 'testing', lastActivity: '', label: '' }))).toBe('Testing ...');
  });
});
