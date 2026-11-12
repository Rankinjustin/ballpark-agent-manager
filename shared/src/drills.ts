import type { Drill, RosterEntry } from './types';

export interface DrillOptions {
  /** Batting practice is on: some position player is testing at the turtle. */
  bpActive?: boolean;
}

/**
 * Working drills for a player, excluding test stations (cage / bullpen). Pitchers shag fly balls only while batting
 * practice is on.
 */
export function drillsFor(p: RosterEntry, opts: DrillOptions = {}): Drill[] {
  let drills: Drill[];
  switch (p.position) {
    case 'P':
      drills = ['longToss', 'partnerCatch', 'pitcherStretch', 'pitcherFielding'];
      if (opts.bpActive) drills.push('shagFlies');
      return drills;
    case 'C':
      drills = ['blocking', 'framing', 'partnerCatch'];
      break;
    case '1B':
    case '3B':
      drills = ['grounders', 'partnerCatch'];
      break;
    case '2B':
    case 'SS':
      drills = ['grounders', 'doublePlay', 'partnerCatch'];
      break;
    case 'LF':
    case 'CF':
    case 'RF':
      drills = ['flyBalls', 'longToss'];
      break;
    default:
      drills = ['battingPractice', 'partnerCatch'];
  }
  if (p.speed) drills.push('baserunning');
  return drills;
}

export function testStation(p: RosterEntry): 'cage' | 'bullpen' {
  return p.position === 'P' ? 'bullpen' : 'cage';
}

/** Deterministic choice from drillsFor(p, opts). */
export function pickDrill(p: RosterEntry, seed: number, opts: DrillOptions = {}): Drill {
  const d = drillsFor(p, opts);
  const i = ((Math.trunc(seed) % d.length) + d.length) % d.length;
  return d[i]!;
}
