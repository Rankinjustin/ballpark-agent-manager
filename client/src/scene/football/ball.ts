// A football, pointing along y.
import * as THREE from 'three';
import { at, merge, paint } from '../figureParts';
import { BALL } from './drills';

const LEATHER = new THREE.Color('#8a4522'), LACE = new THREE.Color('#f4f1e8');

export function ballShape(): THREE.BufferGeometry {
  const half = BALL.long / 2, round = Array.from({ length: 15 }, (_, i) => {
    const t = (i / 14) * 2 - 1;
    return new THREE.Vector2(BALL.r * (1 - t * t) ** 0.72, t * half);
  });
  const lace = (y: number, w: number, h: number) => paint(at(new THREE.BoxGeometry(w, h, 0.006), 0, y, BALL.r), LACE);
  return merge([paint(new THREE.LatheGeometry(round, 14), LEATHER), lace(0, 0.008, 0.11), ...[-0.042, -0.021, 0, 0.021, 0.042].map((y) => lace(y, 0.034, 0.007))]);
}

export const ballPaint = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
