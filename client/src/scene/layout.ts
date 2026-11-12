// Pure field layout. Metres; home plate at the origin, +z toward centre field, +y up.
// Seen from home plate looking out, first base is on the right, which in these axes is -x.
import { pickDrill, testStation, type Assignment, type BallparkState, type Drill, type Job, type PlayerStatus,
  type RosterEntry } from '@bb/shared';

export type Vec3 = [number, number, number];
/** manager / umpire / trainer: a manager job's player in the dugout, at the umpire, or in the trainer's room. */
export type Target = Drill | 'dugout' | 'cage' | 'bullpen' | 'manager' | 'umpire' | 'trainer';

const R2 = Math.SQRT1_2;
export const BASE_DIAG = 27.432 * R2; // 90 ft base path, projected on x and z
export const MOUND: [number, number] = [0, 18.44];
export const MOUND_RADIUS = 2.74;
export const MOUND_HEIGHT = 0.254;
export const FIRST: [number, number] = [-BASE_DIAG, BASE_DIAG];
export const SECOND: [number, number] = [0, 2 * BASE_DIAG];
export const THIRD: [number, number] = [BASE_DIAG, BASE_DIAG];
/** Distance from a foul line to the stands' front wall. */
export const FOUL_WALL = 18;
/** One foot in metres; the rulebook gives field markings in feet. */
export const FT = 0.3048;

/** Point `along` metres down the foul line on `side` (-1 first base, +1 third), `off` metres into foul ground. */
export function linePoint(side: -1 | 1, along: number, off: number): [number, number] {
  return [side * (along + off) * R2, (along - off) * R2];
}

/**
 * Next batter's boxes, per Official Baseball Rules Diagram No. 1: 5 ft circles 37 ft to either side of home plate,
 * on a line 10 ft behind it (centres 74 ft apart). First-base side first.
 */
export const ON_DECK = {
  radius: 2.5 * FT,
  centers: [[-37 * FT, -10 * FT], [37 * FT, -10 * FT]] as [[number, number], [number, number]],
};

/**
 * Coach's boxes, per Official Baseball Rules Diagram No. 1: a 20 ft line parallel to the foul line and 15 ft from it,
 * ending level with the base (90 ft down the line), with short sides (1-10 ft; we draw 10 ft) running away from the
 * field. Distances in metres down the line (near/far) and out from it (line/depth).
 */
export const COACH_BOX = { near: 70 * FT, far: 90 * FT, line: 15 * FT, depth: 10 * FT };

/** The coach's box on `side` as an open polyline: near short side, the long side, far short side. */
export function coachBoxLines(side: -1 | 1): [number, number][] {
  const { near, far, line, depth } = COACH_BOX;
  return [linePoint(side, near, line + depth), linePoint(side, near, line), linePoint(side, far, line),
    linePoint(side, far, line + depth)];
}

/** A rectangle on the ground. Local +z faces the field; local x runs along its long side. */
export interface Zone { center: [number, number]; yaw: number; w: number; d: number }

/** Zone set against a foul line. side -1 = first-base line, +1 = third-base line. */
function lineZone(side: -1 | 1, along: number, offset: number, w: number, d: number): Zone {
  // u runs down the line, n points into foul ground.
  const cx = (side * along + side * offset) * R2;
  const cz = (along - offset) * R2;
  return { center: [cx, cz], yaw: -side * Math.PI / 4, w, d };
}

export const ZONES = {
  dugout: lineZone(-1, 20, 15, 26, 4.5),
  /** Trainer's room: manager jobs whose process died wait here for a Resume. */
  trainer: lineZone(-1, 37, 15.5, 8, 4),
  /** On-field batting practice: the turtle over home plate plus its waiting line behind, first-base side. */
  cage: { center: [-8, -0.5], yaw: 0, w: 20, d: 7 } as Zone,
  /**
   * Home bullpen behind the left-centre wall, as at the real park (about 2.5 m clear of the fence at its nearest
   * corner); local +z faces home plate.
   */
  bullpen: { center: [124.5 * Math.sin(0.37), 124.5 * Math.cos(0.37)], yaw: 0.37 + Math.PI, w: 26, d: 10 } as Zone,
} satisfies Record<string, Zone>;

export function zoneToWorld(z: Zone, lx: number, lz: number): [number, number] {
  const c = Math.cos(z.yaw), s = Math.sin(z.yaw);
  return [z.center[0] + lx * c + lz * s, z.center[1] - lx * s + lz * c];
}

export function worldToZone(z: Zone, x: number, wz: number): [number, number] {
  const dx = x - z.center[0], dz = wz - z.center[1];
  const c = Math.cos(z.yaw), s = Math.sin(z.yaw);
  return [dx * c - dz * s, dx * s + dz * c];
}

export function inZone(z: Zone, p: readonly number[]): boolean {
  const [lx, lz] = worldToZone(z, p[0]!, p[2]!);
  return Math.abs(lx) <= z.w / 2 && Math.abs(lz) <= z.d / 2;
}

/** Bullpen mound and plate, in bullpen-zone local coordinates. */
export const BULLPEN_MOUND_LOCAL: [number, number] = [-8, -1.5];
export const BULLPEN_PLATE_LOCAL: [number, number] = [-8 + 18.44, -1.5];
/** The manager stands on the field just outside the home-plate end of the dugout (dugout-local coordinates). */
export const MANAGER_LOCAL: [number, number] = [9, 3.4];
/** The plate umpire, behind the batting cage over home plate, facing the field. */
export const UMPIRE: [number, number] = [0, -4.8];
/** Where the batting-practice thrower stands, behind an L-screen in front of the mound. */
export const BP_THROWER: [number, number] = [0, 14.5];
/** Scoreboard in centre field, facing home plate. */
export const SCOREBOARD = { position: [0, 21, 146] as Vec3, width: 34, height: 13 };

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function moundHeight(dx: number, dz: number): number {
  return MOUND_HEIGHT * (1 - smoothstep(0.7, MOUND_RADIUS, Math.hypot(dx, dz)));
}

const BULLPEN_MOUND_WORLD = zoneToWorld(ZONES.bullpen, ...BULLPEN_MOUND_LOCAL);

/** Ground height at (x, z): flat except the game mound and the bullpen mound. */
export function groundY(x: number, z: number): number {
  return Math.max(moundHeight(x - MOUND[0], z - MOUND[1]),
    moundHeight(x - BULLPEN_MOUND_WORLD[0], z - BULLPEN_MOUND_WORLD[1]));
}

/** Spread for slot s around a point: 0, +1, -1, +2, -2 ... steps. */
function fan(s: number): number {
  return s === 0 ? 0 : (s % 2 === 1 ? 1 : -1) * Math.ceil(s / 2);
}

/** Offset along the direction perpendicular to the line from home plate to (x, z). */
function acrossHome(x: number, z: number, s: number, step: number): [number, number] {
  const r = Math.hypot(x, z) || 1;
  const k = fan(s) * step;
  return [x + (z / r) * k, z - (x / r) * k];
}

function stationSpot(zone: Zone, active: [number, number], s: number): [number, number] {
  if (s === 0) return zoneToWorld(zone, ...active);
  // Waiting line on the field side of the zone.
  return zoneToWorld(zone, -zone.w / 2 + 2 + (s - 1) * 1.7, zone.d / 2 - 1);
}

function dugoutSpot(s: number): [number, number] {
  // Three staggered rows, front rail first.
  const row = s % 3;
  const col = Math.floor(s / 3) % 15;
  return zoneToWorld(ZONES.dugout, -11.2 + col * 1.6 + (row === 1 ? 0.8 : 0), 1.4 - row * 1.4);
}

/** A huddle in front of the manager: slot 0 faces him, the rest fan out to either side. */
function managerSpot(s: number): [number, number] {
  return zoneToWorld(ZONES.dugout, MANAGER_LOCAL[0] + fan(s) * 1.6, MANAGER_LOCAL[1] + 1.8);
}

/** Beside the umpire, alternating sides, a step behind him. */
function umpireSpot(s: number): [number, number] {
  return [fan(s + 1) * 1.6, UMPIRE[1] - 0.6];
}

/** Two rows of four in the trainer's room. */
function trainerSpot(s: number): [number, number] {
  return zoneToWorld(ZONES.trainer, -3 + (s % 4) * 2, Math.floor(s / 4) % 2 === 0 ? 0.8 : -0.8);
}

const GROUNDER_SPOT: Partial<Record<RosterEntry['position'], [number, number]>> = {
  '1B': [-20, 24], '2B': [-9, 35], 'SS': [10, 34], '3B': [21, 24],
};
const DP_SPOT: Partial<Record<RosterEntry['position'], [number, number]>> = { '2B': [-6, 36], 'SS': [6, 36] };
const FLY_SPOT: Partial<Record<RosterEntry['position'], [number, number]>> = {
  LF: [38, 80], CF: [0, 96], RF: [-38, 80],
};

/** Pairs 4-7 of a throwing drill stand half a row over from pairs 0-3. */
function between(pair: number, half: number): number {
  return Math.floor(pair / 4) % 2 === 1 ? half : 0;
}

function xz(target: Target, p: RosterEntry, s: number): [number, number] {
  const pair = Math.floor(s / 2), side = s % 2;
  switch (target) {
    case 'dugout': return dugoutSpot(s);
    case 'manager': return managerSpot(s);
    case 'umpire': return umpireSpot(s);
    case 'trainer': return trainerSpot(s);
    case 'cage':
      // Batter in the box under the turtle; the line waits behind it toward the first-base side.
      return s === 0 ? [p.bats === 'L' ? -0.9 : 0.9, 0] : [-4.5 - (s - 1) * 1.6, -2];
    case 'bullpen': return stationSpot(ZONES.bullpen, BULLPEN_MOUND_LOCAL, s);
    // The throwing area is right field beside our first-base dugout. Pairs throw along the foul line: long toss on
    // the fair grass, catch play and stretching in foul ground down the line from the trainer's room.
    // Four pairs per drill fit side by side; a fifth to eighth pair stands between those rows.
    case 'partnerCatch': return linePoint(-1, side === 0 ? 45 : 59, 2.5 + (pair % 4) * 3 + between(pair, 1.5));
    case 'longToss': {
      // 56 m apart; deeper pairs step back a little so the near man stays off the infield dirt.
      const k = pair % 4, near = 42 + k * 0.5;
      return linePoint(-1, side === 0 ? near : near + 56, -4 - k * 2.5 - between(pair, 1.25));
    }
    case 'pitcherStretch': return linePoint(-1, 66 + Math.floor(s / 3) * 2.5, 3 + (s % 3) * 2.5);
    case 'pitcherFielding':
      return s === 0 ? MOUND : [((s - 1) % 5) * 1.7 - 3.4, 22.5 + Math.floor((s - 1) / 5) * 1.8];
    case 'shagFlies': return [30 - (s % 4) * 4, 92 + Math.floor(s / 4) * 4];
    case 'grounders': return acrossHome(...(GROUNDER_SPOT[p.position] ?? GROUNDER_SPOT.SS!), s, 1.8);
    case 'doublePlay': return acrossHome(...(DP_SPOT[p.position] ?? DP_SPOT.SS!), s, 1.8);
    case 'flyBalls': return acrossHome(...(FLY_SPOT[p.position] ?? FLY_SPOT.CF!), s, 2.5);
    case 'baserunning': return [-2 - s * 1.6, 0.5];
    case 'blocking': return [6 + s * 1.8, 1.5];
    case 'framing': return [6 + s * 1.8, 4.5];
    case 'battingPractice': return teeSpot(s);
  }
}

/**
 * Working batting practice (the DH's drill) is tee / soft-toss work into a net in foul ground up the third-base
 * line; the batter's box under the turtle is for testing only. The net stands TEE_NET_GAP in front (+z).
 */
export const TEE_NET_GAP = 2.4;
export function teeSpot(s: number): [number, number] {
  return [12.5 + s * 2.4, 10.5];
}

/** Where player p stands for a drill or station, as slot `slot` among the players sharing it. */
export function anchorFor(drill: Target, p: RosterEntry, slot: number): Vec3 {
  const [x, z] = xz(drill, p, Math.max(0, Math.trunc(slot)));
  return [x, groundY(x, z), z];
}

function yawToward(fx: number, fz: number, tx: number, tz: number): number {
  return Math.atan2(tx - fx, tz - fz);
}

/** Yaw (0 = facing +z) for a batter at a hitter's spot whose pitch comes from direction (mx, mz). */
function batterYaw(p: RosterEntry, mx: number, mz: number): number {
  // A right-handed hitter's left shoulder points at the pitcher.
  return p.bats === 'L' ? Math.atan2(mz, -mx) : Math.atan2(-mz, mx);
}

/** Facing for a player at his anchor. drillPose offsets are applied in this frame. */
export function facingFor(target: Target, p: RosterEntry, slot: number): number {
  const [x, , z] = anchorFor(target, p, slot);
  switch (target) {
    case 'dugout':
    case 'trainer': return ZONES.dugout.yaw;
    case 'manager': {
      const m = zoneToWorld(ZONES.dugout, ...MANAGER_LOCAL);
      return yawToward(x, z, m[0], m[1]);
    }
    case 'umpire': return yawToward(x, z, UMPIRE[0], UMPIRE[1]);
    case 'cage': return slot === 0 ? batterYaw(p, 0, 1) : yawToward(x, z, 0, 0);
    case 'bullpen': {
      if (slot > 0) return ZONES.bullpen.yaw;
      const pl = zoneToWorld(ZONES.bullpen, ...BULLPEN_PLATE_LOCAL);
      return yawToward(x, z, pl[0], pl[1]);
    }
    case 'partnerCatch':
    case 'longToss': {
      // Straight at the partner (drillScenes puts him dead ahead).
      const o = anchorFor(target, p, slot % 2 === 0 ? slot + 1 : slot - 1);
      return yawToward(x, z, o[0], o[2]);
    }
    case 'baserunning': return 0;
    case 'blocking':
    case 'framing': return yawToward(x, z, MOUND[0], MOUND[1]);
    case 'battingPractice': return batterYaw(p, 0, 1); // hitting toward the net at +z
    default: return yawToward(x, z, 0, 0);
  }
}

export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A working player switches drills this often (spec section 5: the field looks alive). */
export const DRILL_ROTATION_MS = 90_000;

/** Seed for pickDrill: the session hash, advanced by one every DRILL_ROTATION_MS since the job started. */
export function drillSeed(a: Pick<Assignment, 'sessionId' | 'startedAt'>, now: number): number {
  return hashString(a.sessionId) + Math.max(0, Math.floor((now - a.startedAt) / DRILL_ROTATION_MS));
}

const DUGOUT_STATUSES: ReadonlySet<PlayerStatus> = new Set(['idle', 'waiting', 'done', 'error']);

export interface Placement {
  player: RosterEntry;
  assignment: Assignment | undefined;
  status: PlayerStatus;
  target: Target;
  slot: number;
}

/** Where a manager job's player stands for its phase, or undefined to place him like any other player. */
export function jobTarget(job: Job | undefined): Target | undefined {
  if (!job) return undefined;
  if (job.phase === 'dugout' && job.dugout.some((d) => d.answer === undefined)) return 'manager';
  if (job.phase === 'umpire') return 'umpire';
  if (job.phase === 'trainer') return 'trainer';
  return undefined;
}

/**
 * Where every roster player goes. Unassigned and idle/waiting/done/error players sit in the dugout; manager-job
 * players with open dugout items huddle with the manager, finished ones report to the umpire and dead ones wait in
 * the trainer's room.
 */
export function placements(state: Pick<BallparkState, 'roster' | 'assignments'> & { jobs?: Job[] },
  now = Date.now()): Placement[] {
  const byPlayer = new Map(state.assignments.map((a) => [a.playerId, a]));
  const jobs = new Map((state.jobs ?? []).map((j) => ['job:' + j.id, j]));
  const used = new Map<Target, number>();
  const jobTargetOf = (a: Assignment | undefined) =>
    a?.source === 'manager' ? jobTarget(jobs.get(a.sessionId)) : undefined;
  // Batting practice is on while some hitter is testing at the turtle; only then do pitchers shag fly balls.
  const bpActive = state.roster.some((player) => {
    const a = byPlayer.get(player.id);
    return a?.status === 'testing' && testStation(player) === 'cage' && !jobTargetOf(a);
  });
  return state.roster.map((player) => {
    const a = byPlayer.get(player.id);
    const status: PlayerStatus = a?.status ?? 'idle';
    let target: Target = 'dugout';
    const jt = jobTargetOf(a);
    if (jt) target = jt;
    else if (a && !DUGOUT_STATUSES.has(status)) {
      target = status === 'testing' ? testStation(player) : pickDrill(player, drillSeed(a, now), { bpActive });
    }
    const slot = used.get(target) ?? 0;
    used.set(target, slot + 1);
    return { player, assignment: a, status, target, slot };
  });
}

/** Outfield fence distance from home plate at angle theta (radians from centre field, + toward left field). */
export function fenceDistance(theta: number): number {
  const c = Math.cos(2 * theta);
  return 105 + 17 * c * c * (Math.abs(theta) < Math.PI / 4 ? 1 : 0.3);
}

/** Signed distance of (x, z) from the foul line on `side` (positive in foul ground). */
function foulDistance(side: -1 | 1, x: number, z: number): number {
  return (side * x - z) * R2;
}

/** True if (x, z) is in the playing area: inside the fence, foul walls and backstop, with a small margin. */
export function onField(x: number, z: number): boolean {
  if (z < -15) return false;
  if (foulDistance(-1, x, z) > FOUL_WALL - 1.5 || foulDistance(1, x, z) > FOUL_WALL - 1.5) return false;
  return Math.hypot(x, z) < fenceDistance(Math.atan2(x, z)) - 2;
}

function fenceThetaMax(): number {
  let lo = Math.PI / 4, hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2, r = fenceDistance(m);
    if (foulDistance(1, r * Math.sin(m), r * Math.cos(m)) < FOUL_WALL) lo = m; else hi = m;
  }
  return lo;
}

export const FENCE_THETA_MAX = fenceThetaMax();

export interface BoundaryPoint { x: number; z: number; kind: 'fence' | 'foul' | 'backstop' }

/**
 * The field's outer edge (front of the stands) as a closed loop, counter-clockwise seen from above:
 * outfield fence from the left-field corner to the right-field corner, the first-base foul wall,
 * the backstop arc behind home, and the third-base foul wall.
 */
export function fieldBoundary(): BoundaryPoint[] {
  const pts: BoundaryPoint[] = [];
  const tm = FENCE_THETA_MAX;
  const nFence = 120;
  for (let i = 0; i <= nFence; i++) {
    const th = tm - (2 * tm * i) / nFence;
    const r = fenceDistance(th);
    pts.push({ x: r * Math.sin(th), z: r * Math.cos(th), kind: 'fence' });
  }
  // First-base foul wall from the right-field corner toward home.
  const corner = pts[pts.length - 1]!;
  const along0 = (-corner.x + corner.z) * R2; // distance down the line at the corner
  const wall = (side: -1 | 1, a: number): BoundaryPoint =>
    ({ x: side * (a + FOUL_WALL) * R2, z: (a - FOUL_WALL) * R2, kind: 'foul' });
  const nWall = 24;
  const aEnd = 6;
  for (let i = 1; i <= nWall; i++) pts.push(wall(-1, along0 + ((aEnd - along0) * i) / nWall));
  // Backstop arc around home, from the first-base wall end to the third-base wall end.
  const s = wall(-1, aEnd), e = wall(1, aEnd);
  const back = 18;
  const nArc = 24;
  for (let i = 1; i < nArc; i++) {
    const u = i / nArc;
    const ang = Math.PI * u; // 0..pi
    const x = s.x + (e.x - s.x) * u;
    const zLine = s.z + (e.z - s.z) * u;
    const z = zLine - (zLine + back) * Math.sin(ang);
    pts.push({ x, z, kind: 'backstop' });
  }
  for (let i = 0; i < nWall; i++) pts.push(wall(1, aEnd + ((along0 - aEnd) * i) / nWall));
  return pts;
}
