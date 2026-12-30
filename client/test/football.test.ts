import { describe, expect, it } from 'vitest';
import { loadRoster } from '@bb/shared';
import { anchorFor, COACH, COACH_YAW, facingFor, onField, wallRing } from '../src/scene/football/layout';

const p = loadRoster('packers2026')[0]!;
const spots = (target: 'dugout' | 'manager' | 'trainer', n: number) => Array.from({ length: n }, (_, s) => anchorFor(target, p, s));

describe('the football stadium', () => {
  it('everybody at the bench, in the tent and in the line at the coach has room, inside the wall', () => {
    const all = [...spots('dugout', 45), ...spots('trainer', 8), ...spots('manager', 100).slice(0, 56), [COACH[0], 0, COACH[1]]];
    all.forEach(([x, , z], i) => {
      expect(onField(x!, z!), `${i}: ${x} ${z}`).toBe(true);
      for (const [x2, , z2] of all.slice(i + 1)) expect(Math.hypot(x! - x2!, z! - z2!), `${x} ${z} and ${x2} ${z2}`).toBeGreaterThan(0.9);
    });
  });

  it('the first in line and the coach look at each other', () => {
    const [x, , z] = anchorFor('manager', p, 0), yaw = facingFor('manager', p, 0);
    const ahead = (from: number[], a: number) => [from[0]! + Math.sin(a) * 1.9, from[1]! + Math.cos(a) * 1.9];
    expect(Math.hypot(ahead([x, z], yaw)[0]! - COACH[0], ahead([x, z], yaw)[1]! - COACH[1])).toBeLessThan(0.1);
    expect(Math.hypot(ahead(COACH, COACH_YAW)[0]! - x, ahead(COACH, COACH_YAW)[1]! - z)).toBeLessThan(0.1);
  });

  it('the wall is a closed loop outside the field, with directions that point away from it', () => {
    const ring = wallRing();
    ring.forEach((r, i) => {
      const next = ring[(i + 1) % ring.length]!;
      expect(Math.hypot(next.x - r.x, next.z - r.z)).toBeLessThan(3);
      expect(Math.hypot(r.nx, r.nz)).toBeCloseTo(1);
      expect(r.x * r.nx + r.z * r.nz).toBeGreaterThan(20);
      expect(onField(r.x, r.z)).toBe(false);
    });
  });
});
