// Plain-English names for what a player is doing on the field.
import type { Assignment } from '@bb/shared';
import type { Target } from './layout';
import { SPORT } from './sport';

export function drillLabel(d: Target): string {
  return SPORT.words.spots[d];
}

/** "<ball> <drill> · <activity>", cut to `max` characters with an ellipsis. */
export function activityLine(d: Target, activity: string, max = 60): string {
  const a = activity.replace(/\s+/g, ' ').trim();
  const s = `${SPORT.words.ball} ${SPORT.words.spots[d]}${a ? ` · ${a}` : ''}`;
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
