import type { RosterEntry } from '@bb/shared';

/**
 * Who is working where, keyed `${target}:${slot}`, so a figure can tell whether its throwing partner is a real player
 * and the Facilities staff (BP thrower, bullpen catcher) know whether anyone is hitting or pitching to them.
 * `locked` is true once the player has jogged to his spot and is running the drill.
 */
export interface Occupant { player: RosterEntry; locked: boolean }
export const drillOccupants = new Map<string, Occupant>();
