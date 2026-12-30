import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadRoster } from '@bb/shared';
import { drillPeriod, drillPose, type PoseKind } from '../src/scene/drillMotion';
import { handPoint, HIT, newPose, RIG } from '../src/scene/pose';
import { newSceneFrame } from '../src/scene/scene';
import { makeScene, sceneFrame } from '../src/scene/drillScenes';
import { readBody } from '../src/scene/playerBody';
import { applyPose, type Bones } from '../src/scene/Rig';

const bytes = readFileSync(join(__dirname, '../public/look/player.bin'));
const body = readBody(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer);
const roster = loadRoster('brewers2026');
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The same joints as in Rig, without React, holding the bat like the body of look `n`. */
function figure(n: number): Bones {
  const g = (p: THREE.Object3D | null, x = 0, y = 0, z = 0) => { const o = new THREE.Group(); o.position.set(x, y, z); p?.add(o); return o; };
  const root = g(null), hips = g(root, 0, RIG.thigh + RIG.shin + 0.01), torso = g(hips);
  const leg = (s: number) => { const thigh = g(hips, s * RIG.hipX), knee = g(thigh, 0, -RIG.thigh); return [thigh, knee, g(knee, 0, -RIG.ankle)] as const; };
  const arm = (s: number) => { const sh = g(torso, s * RIG.shoulderX, RIG.shoulderY); return [sh, g(sh, 0, -RIG.upperArm)] as const; };
  const [thighL, kneeL, footL] = leg(1), [thighR, kneeR, footR] = leg(-1), [shL, elL] = arm(1), [shR, elR] = arm(-1);
  const hold = (S: 'L' | 'R') => {
    const { bind, grip } = body.looks[n]!, m = new THREE.Matrix4().fromArray(bind[`el${S}`]!).invert();
    return { c: V(...grip[S].c as [number, number, number]).applyMatrix4(m), to: V(...grip[S].to as [number, number, number]).transformDirection(m) };
  };
  return { root, hips, torso, thighL, thighR, kneeL, kneeR, footL, footR, shL, shR, elL, elR, batPivot: g(torso), hold: { L: hold('L'), R: hold('R') } };
}

describe("the players' body", () => {
  it('has few enough triangles, close by and far away', () => {
    const triangles = (l: 'near' | 'far') => (body.parts[l].reduce((n, p) => n + p[1], 0) + body.glove[l][1]) / 3;
    expect(triangles('near')).toBeLessThan(13000);
    expect(triangles('far')).toBeLessThan(2500);
    expect(body.get('index').every((i) => i < body.get('uv').length / 2)).toBe(true);
  });

  it('has its joints where the drills have theirs', () => {
    for (const { bind } of body.looks) for (const [S, s] of [['L', 1], ['R', -1]] as const) {
      const at = (n: string) => V(...bind[n + S]!.slice(12, 15) as [number, number, number]);
      expect(at('thigh').distanceTo(V(s * RIG.hipX, 0, 0))).toBeLessThan(0.03);
      expect(at('thigh').distanceTo(at('knee'))).toBeCloseTo(RIG.thigh, 1);
      expect(at('sh').distanceTo(V(s * RIG.shoulderX, RIG.shoulderY, 0))).toBeLessThan(0.03);
      expect(at('sh').distanceTo(at('el'))).toBeCloseTo(RIG.upperArm, 1);
    }
  });
});

it('glove and throwing hand are where the drills put the ball, in every drill', () => {
  const kinds: PoseKind[] = ['partnerCatch', 'longToss', 'pitcherFielding', 'shagFlies', 'bullpen', 'flyBalls', 'grounders', 'doublePlay', 'blocking', 'framing'];
  const b = figure(0), pose = newPose();
  let off = 0;
  for (const kind of kinds) for (let f = 0; f < 1; f += 0.01) for (const left of [false, true]) {
    drillPose(kind, f * drillPeriod(kind), pose);
    applyPose(b, pose, left, false, false);
    b.root.position.set(...pose.root);
    b.root.rotation.y = pose.yaw;
    b.root.updateMatrixWorld(true);
    for (const glove of [false, true]) {
      const [x, y, z] = glove ? RIG.glove : RIG.hand;
      const own = V(x, y, z).applyMatrix4((glove === left ? b.elR : b.elL).matrixWorld);
      off = Math.max(off, own.distanceTo(V(...handPoint(pose, left, glove, [0, 0, 0]) as [number, number, number])));
    }
  }
  expect(off).toBeLessThan(0.001);
  // The glove's leather is right around that point, and so is the palm.
  const near = (p: Float32Array, to: THREE.Vector3) => { let d = 9; for (let i = 0; i < p.length; i += 3) d = Math.min(d, V(p[i]!, p[i + 1]!, p[i + 2]!).distanceTo(to)); return d; };
  expect(near(body.metres('gp'), V(...RIG.glove))).toBeLessThan(0.05);
  body.looks.forEach((l, n) => {
    const m = new THREE.Matrix4().fromArray(l.bind.elR!);
    expect(near(body.metres(`p${n}`), V(...RIG.hand).applyMatrix4(m))).toBeLessThan(0.05);
  });
});

const BATTING: [PoseKind, 'R' | 'L', number][] = [['cage', 'R', 0], ['cage', 'L', 1], ['battingPractice', 'R', 2], ['battingPractice', 'L', 0],
  ['grounders', 'R', 2], ['flyBalls', 'R', 2], ['doublePlay', 'R', 2]];

it.each(BATTING)('%s (%s): the bat meets the ball, with both hands on it', (kind, bats, look) => {
  const p = roster.find((r) => r.position !== 'P' && r.bats === bats)!, ctx = makeScene(kind, p, 0)!, out = newSceneFrame(), b = figure(look);
  const coach = ctx.actors.findIndex((a) => a.prop === 'fungo'), hit = coach >= 0 ? HIT.fungo : kind === 'cage' ? HIT.cage : HIT.battingPractice;
  let miss = 9, slip = 0;
  for (let f = 0; f < 0.9; f += 0.0005) {
    sceneFrame(ctx, f * ctx.period, out);
    const a = coach >= 0 ? out.actors[coach]! : { p: [0, 0, 0], yaw: 0, pose: out.player, batting: true };
    if (!a.batting) continue;
    applyPose(b, a.pose, false, true, coach < 0 && bats === 'L', hit);
    b.root.position.set(a.p[0]! + a.pose.root[0], a.p[1]! + a.pose.root[1], a.p[2]! + a.pose.root[2]);
    b.root.rotation.y = a.yaw + a.pose.yaw;
    b.root.updateMatrixWorld(true);
    for (const [el, hold] of [[b.elL, b.hold!.L], [b.elR, b.hold!.R]] as const) {
      const q = b.batPivot.worldToLocal(hold.c.clone().applyMatrix4(el.matrixWorld));
      slip = Math.max(slip, Math.hypot(q.x, q.z));
    }
    if (Math.abs(a.pose.armSwing - 0.5) > 0.012) continue;
    // The thick part of the bat.
    const barrel = new THREE.Line3(V(0, 0.4, 0).applyMatrix4(b.batPivot.matrixWorld), V(0, 0.72, 0).applyMatrix4(b.batPivot.matrixWorld));
    for (const ball of out.balls) if (ball.on) { const q = V(...ball.p); miss = Math.min(miss, barrel.closestPointToPoint(q, true, V(0, 0, 0)).distanceTo(q)); }
  }
  expect(ctx.period).toBe(drillPeriod(kind));
  expect(miss).toBeLessThan(0.07);
  expect(slip).toBeLessThan(0.03);
});
