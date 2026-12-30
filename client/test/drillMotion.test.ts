import { describe, expect, it } from 'vitest';
import type { Drill } from '@bb/shared';
import { drillPeriod, drillPose } from '../src/scene/drillMotion';
import type { Pose } from '../src/scene/pose';

const ALL_DRILLS: Drill[] = ['longToss', 'partnerCatch', 'pitcherStretch', 'pitcherFielding', 'shagFlies', 'bullpen',
  'grounders', 'doublePlay', 'flyBalls', 'baserunning', 'blocking', 'framing', 'battingPractice'];

function close(a: Pose, b: Pose) {
  for (let i = 0; i < 3; i++) expect(a.root[i]).toBeCloseTo(b.root[i]!, 6);
  expect(a.yaw).toBeCloseTo(b.yaw, 6);
  expect(a.armSwing).toBeCloseTo(b.armSwing, 6);
  expect(a.crouch).toBeCloseTo(b.crouch, 6);
  expect(a.run).toBeCloseTo(b.run, 6);
}

describe('drillMotion', () => {
  it('drillPose is periodic', () => {
    for (const d of ALL_DRILLS) {
      const P = drillPeriod(d);
      expect(P, d).toBeGreaterThan(0);
      for (const t of [0, 0.37, 1.9, 7.25, 123.4]) close(drillPose(d, t), drillPose(d, t + P));
    }
  });

  it('baserunning moves root', () => {
    const P = drillPeriod('baserunning');
    const r0 = drillPose('baserunning', 0).root;
    let max = 0;
    for (let i = 0; i <= 100; i++) {
      const r = drillPose('baserunning', (P * i) / 100).root;
      max = Math.max(max, Math.hypot(r[0] - r0[0], r[2] - r0[2]));
    }
    expect(max).toBeGreaterThan(5);
  });

  it('poses stay in range', () => {
    for (const d of ALL_DRILLS) {
      for (let i = 0; i < 50; i++) {
        const p = drillPose(d, i * 0.173);
        expect(p.crouch, d).toBeGreaterThanOrEqual(0);
        expect(p.crouch, d).toBeLessThanOrEqual(1);
        expect(Math.abs(p.run), d).toBeLessThanOrEqual(1);
        expect(Number.isFinite(p.armSwing), d).toBe(true);
      }
    }
  });
});
