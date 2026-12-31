// Baseball's answers to sport.ts.
import { pickDrill, testStation, WORDS } from '@bb/shared';
import * as THREE from 'three';
import { BALL_R, hiddenHelpers, makeScene, sceneFrame, sceneTime } from './drillScenes';
import { anchorFor, facingFor, groundY, MANAGER, MANAGER_YAW, onField, type BallparkSpot } from './layout';
import type { Sport } from './sport';
import { jerseyTexture } from './textures';

export const baseball: Sport = {
  words: {
    ...WORDS.baseball, ball: '⚾', chief: 'Skip', manager: 'the manager', resting: 'in dugout',
    spots: {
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
      manager: 'Reporting to the manager',
      trainer: "In the trainer's room",
    } satisfies Record<BallparkSpot, string>,
  },
  camera: { from: [0, 40, -46], at: [0, 0, 42], open: [0, 30] },
  // From behind home plate.
  sun: { from: [-45, 160, -25], turn: 2.2 },
  manager: { at: MANAGER, yaw: MANAGER_YAW, name: 'Skipper' },
  figure: { letters: jerseyTexture, look: (_p, seed) => seed >>> 4, glove: true },
  ball: { shape: () => new THREE.SphereGeometry(BALL_R, 14, 10), r: BALL_R, near: 7,
    paint: () => new THREE.MeshStandardMaterial({ color: '#fbfaf2', emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.45 }) },
  testSpots: new Set(['cage', 'bullpen']),
  // Batting practice is on while some hitter is testing at the turtle; only then do pitchers shag fly balls.
  workSpot: (p, testing, seed, testers) => (testing ? testStation(p)
    : pickDrill(p, seed, { bpActive: testers.some((t) => testStation(t) === 'cage') })),
  waits: (target, slot) => slot > 0 && (target === 'cage' || target === 'bullpen' || target === 'pitcherFielding'),
  anchorFor, facingFor, groundY, onField, makeScene, sceneTime, sceneFrame, hiddenHelpers,
};
