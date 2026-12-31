// Football's answers to sport.ts.
import { WORDS } from '@bb/shared';
import type { Sport } from '../sport';
import * as THREE from 'three';
import type { Target } from '../layout';
import { BALL, drillsFor, makeScene, sceneFrame, sceneTime, testStation, type FootballDrill, type FootballScene } from './drills';
import { ballPaint, ballShape } from './ball';
import { footballLetters, jacketLetters } from './paint';
import { anchorFor, COACH, COACH_YAW, facingFor, onField, TESTING } from './layout';

/** Builds, see LOOKS in client/tools/player/football.mjs: linemen are big, runners and receivers lean. */
const BIG = new Set(['OL', 'DL']), LEAN = new Set(['RB', 'WR', 'DB', 'K', 'P']);

export const football: Sport = {
  words: {
    ...WORDS.football, ball: '🏈', chief: 'Coach', manager: 'the head coach', resting: 'on the bench',
    spots: {
      dropBack: 'Drop back and throw', route: 'Running routes', bags: 'Quick feet over the bags', sled: 'Hitting the sled', tackle: 'Tackling the dummy',
      shuffle: 'Shuffle and tackle', backpedal: 'Backpedal and break', kick: 'Kicking into the net', punt: 'Punting', snap: 'Long snaps',
      stretch: 'Stretching', catch: 'Playing catch', fieldGoal: 'Field goals (testing)', net: 'Throwing into the net (testing)', endZone: 'End zone catches (testing)',
      dugout: 'On the bench', manager: 'Reporting to the head coach', trainer: 'In the medical tent',
    } satisfies Record<FootballDrill | 'dugout' | 'manager' | 'trainer', string>,
  },
  camera: { from: [0, 39, -106], at: [0, 0, 34], open: [0, 0] },
  // From the east, into the faces of the home bench.
  sun: { from: [75, 130, -45], turn: 1.13 },
  manager: { at: COACH, yaw: COACH_YAW, name: 'Coach' },
  figure: { letters: footballLetters, look: (p) => (BIG.has(p.position) ? 2 : LEAN.has(p.position) ? 1 : 0), glove: false, light: 60, jacket: jacketLetters },
  ball: { shape: ballShape, paint: ballPaint, r: BALL.r, near: 40 },
  testSpots: new Set(Object.keys(TESTING) as Target[]),
  workSpot: (p, testing, seed) => { const d = drillsFor(p); return testing ? testStation(p) : d[seed % d.length]!; },
  waits: (target, slot) => slot >= (TESTING[target as FootballDrill] ?? Infinity),
  anchorFor, facingFor, onField,
  groundY: () => 0,
  makeScene: (kind, p, slot) => makeScene(kind as FootballDrill, p, slot),
  sceneTime: (kind, slot, clock, seed) => sceneTime(kind as FootballDrill, slot, clock, seed),
  sceneFrame: (scene, t, out, partner) => sceneFrame(scene as FootballScene, t, out, partner),
  hiddenHelpers: (scenes) => scenes.map(() => []),
};
