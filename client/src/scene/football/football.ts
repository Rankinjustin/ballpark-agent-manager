// Football's answers to sport.ts.
import type { Sport } from '../sport';
import { newSceneFrame } from '../scene';
import { footballLetters } from './paint';
import { anchorFor, COACH, COACH_YAW, facingFor, onField } from './layout';

/** Builds, see LOOKS in client/tools/player/football.mjs: linemen are big, runners and receivers lean. */
const BIG = new Set(['OL', 'DL']), LEAN = new Set(['RB', 'WR', 'DB', 'K', 'P']);

export const football: Sport = {
  words: {
    title: 'Lambeau Field', ball: '🏈', chief: 'Coach', manager: 'the head coach', resting: 'on the bench',
    spots: { dugout: 'On the bench', manager: 'Reporting to the head coach', trainer: 'In the medical tent' } as Sport['words']['spots'],
  },
  camera: { from: [0, 39, -106], at: [0, 0, 34], open: [0, 0] },
  // From the east, into the faces of the home bench.
  sun: { from: [75, 130, -45], turn: 1.13 },
  manager: { at: COACH, yaw: COACH_YAW, name: 'Coach' },
  figure: { letters: footballLetters, look: (p) => (BIG.has(p.position) ? 2 : LEAN.has(p.position) ? 1 : 0), glove: false },
  testSpots: new Set(),
  workSpot: () => 'dugout',
  waits: () => false,
  anchorFor, facingFor, onField,
  groundY: () => 0,
  makeScene: () => null,
  sceneTime: (_kind, _slot, clock) => clock,
  sceneFrame: () => newSceneFrame(),
  hiddenHelpers: (scenes) => scenes.map(() => []),
};
