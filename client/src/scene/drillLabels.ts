// Plain-English names for what a player is doing on the field.
import type { Assignment, Drill } from '@bb/shared';

export type LabelTarget = Drill | 'cage' | 'bullpen' | 'dugout' | 'manager' | 'umpire' | 'trainer';

const LABEL: Record<LabelTarget, string> = {
  longToss: 'Long toss',
  partnerCatch: 'Playing catch',
  pitcherStretch: 'Stretching',
  pitcherFielding: 'Pitcher fielding practice',
  shagFlies: 'Shagging fly balls',
  flyBalls: 'Fly ball practice',
  grounders: 'Taking grounders',
  doublePlay: 'Turning double plays',
  baserunning: 'Running the bases',
  blocking: 'Blocking drill',
  framing: 'Framing pitches',
  battingPractice: 'Tee work',
  cage: 'Batting practice (testing)',
  bullpen: 'Bullpen session (testing)',
  dugout: 'In the dugout',
  manager: 'Talking to the manager',
  umpire: 'Reporting to the umpire',
  trainer: "In the trainer's room",
};

export function drillLabel(d: LabelTarget): string {
  return LABEL[d];
}

/** "⚾ <drill> · <activity>", cut to `max` characters with an ellipsis. */
export function activityLine(d: LabelTarget, activity: string, max = 60): string {
  const a = activity.replace(/\s+/g, ' ').trim();
  const s = `⚾ ${LABEL[d]}${a ? ` · ${a}` : ''}`;
  const chars = Array.from(s);
  return chars.length <= max ? s : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}


/**
 * The main status line for a player: his goal sentence, else what he is doing now, else the job label. While a test
 * runs it reads "Testing ...".
 */
export function statusText(a: Pick<Assignment, 'status' | 'lastActivity' | 'label' | 'goal'> | undefined): string {
  if (!a) return '';
  const text = (a.goal?.trim() || a.lastActivity.trim() || a.label.trim()).replace(/\s+/g, ' ');
  if (a.status !== 'testing' || /^testing\b/i.test(text)) return text;
  return text ? `Testing ... ${text}` : 'Testing ...';
}
