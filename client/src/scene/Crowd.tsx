// The seats and the fans in them, one section at a time: a section out of view isn't drawn, and one close by gets finer shapes.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fanGeometry, seatGeometry, sections, type Seat } from './crowdParts';
import { CREAM, GOLD, NAVY, rng } from './textures';

const FANS = 0.24;
const SHIRTS = [NAVY, NAVY, NAVY, GOLD, GOLD, CREAM, '#ffffff', '#6e7783', '#2f5fa8', '#b8292f'];
// Dark green seats, as in the Milwaukee park.
const GREENS = ['#1e5a3a', '#174a2f'];

type Shapes = Record<'seat' | 'fan', { near: THREE.BufferGeometry; far: THREE.BufferGeometry }> & { mat: THREE.Material };

function Section({ seats, seed, shapes, chairs, shirts, near }: { seats: Seat[]; seed: number; shapes: Shapes; chairs: boolean; shirts: string[]; near: number }) {
  const seatRef = useRef<THREE.InstancedMesh>(null);
  const fanRef = useRef<THREE.InstancedMesh>(null);
  const taken = useMemo(() => { const r = rng(seed); return seats.filter(() => r() < FANS); }, [seats, seed]);

  useLayoutEffect(() => {
    const o = new THREE.Object3D(), c = new THREE.Color(), r = rng(seed + 1);
    const fill = (m: THREE.InstancedMesh, list: Seat[], colours: string[], down: number, loose: number) => {
      list.forEach((s, i) => {
        o.position.set(s.x, s.y - down, s.z);
        o.rotation.set(0, s.yaw + (r() - 0.5) * loose, 0);
        o.scale.setScalar(1 + (r() - 0.5) * loose * 0.32);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, c.set(colours[Math.floor(r() * colours.length)]!));
      });
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    };
    fill(seatRef.current!, seats, GREENS, 0, 0);
    fill(fanRef.current!, taken, shirts, 0.12, 0.5);
  }, [seats, taken, seed, shirts]);

  useFrame(({ camera }) => {
    const seat = seatRef.current!, fan = fanRef.current!, s = seat.boundingSphere!;
    const size = camera.position.distanceTo(s.center) - s.radius < near ? 'near' : 'far';
    seat.geometry = shapes.seat[size];
    fan.geometry = shapes.fan[size];
  });

  return (
    <>
      <instancedMesh ref={seatRef} args={[shapes.seat.far, shapes.mat, seats.length]} receiveShadow visible={chairs} />
      <instancedMesh ref={fanRef} args={[shapes.fan.far, shapes.mat, taken.length]} receiveShadow />
    </>
  );
}

/** `centre`: the middle of the field on the z axis. `near`: closer than this to the edge of a section, its shapes are finer.
 * `wedges`: sections all around; a stand with one tall deck needs more. Without `chairs` the seats are benches, which the stand already has. */
export function Crowd({ seats, centre = 45, chairs = true, shirts = SHIRTS, near = 16, wedges = 32 }: {
  seats: Seat[]; centre?: number; chairs?: boolean; shirts?: string[]; near?: number; wedges?: number }) {
  const parts = useMemo(() => sections(seats, centre, wedges), [seats, centre, wedges]);
  const shapes = useMemo<Shapes>(() => ({
    seat: { near: seatGeometry(true), far: seatGeometry(false) },
    fan: { near: fanGeometry(true), far: fanGeometry(false) },
    mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
  }), []);
  return <>{parts.map((s, i) => <Section key={i} seats={s} seed={i * 2 + 9} shapes={shapes} chairs={chairs} shirts={shirts} near={near} />)}</>;
}
