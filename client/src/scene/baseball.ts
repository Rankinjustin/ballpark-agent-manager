// Baseball's answers to sport.ts.
import { pickDrill, testStation } from '@bb/shared';
import { hiddenHelpers, makeScene, sceneFrame, sceneTime } from './drillScenes';
import { anchorFor, facingFor, groundY, MANAGER, MANAGER_YAW, onField } from './layout';
import type { Sport } from './sport';
import { jerseyTexture } from './textures';

export const baseball: Sport = {
  words: {
    title: 'Brewers Ballpark', ball: '⚾', chief: 'Skip', manager: 'the manager', resting: 'in dugout',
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
    },
  },
  camera: { from: [0, 40, -46], at: [0, 0, 42], open: [0, 30] },
  // From behind home plate.
  sun: { from: [-45, 160, -25], turn: 2.2 },
  manager: { at: MANAGER, yaw: MANAGER_YAW, name: 'Skipper' },
  figure: { letters: jerseyTexture, look: (_p, seed) => seed >>> 4, glove: true },
  testSpots: new Set(['cage', 'bullpen']),
  // Batting practice is on while some hitter is testing at the turtle; only then do pitchers shag fly balls.
  workSpot: (p, testing, seed, testers) => (testing ? testStation(p)
    : pickDrill(p, seed, { bpActive: testers.some((t) => testStation(t) === 'cage') })),
  waits: (target, slot) => slot > 0 && (target === 'cage' || target === 'bullpen' || target === 'pitcherFielding'),
  anchorFor, facingFor, groundY, onField, makeScene, sceneTime, sceneFrame, hiddenHelpers,
};
