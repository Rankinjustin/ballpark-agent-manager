// Football's answers to sport.ts.
import type { Sport } from '../sport';
import { newSceneFrame } from '../scene';
import { anchorFor, COACH, COACH_YAW, facingFor, onField } from './layout';

export const football: Sport = {
  words: {
    title: 'Lambeau Field', ball: '🏈', chief: 'Coach', manager: 'the head coach', resting: 'on the bench',
    spots: { dugout: 'On the bench', manager: 'Reporting to the head coach', trainer: 'In the medical tent' } as Sport['words']['spots'],
  },
  camera: { from: [0, 39, -106], at: [0, 0, 34], open: [0, 0] },
  manager: { at: COACH, yaw: COACH_YAW, name: 'Coach' },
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
