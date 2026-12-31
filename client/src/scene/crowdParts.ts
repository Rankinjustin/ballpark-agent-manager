// Seats and fans: their shapes for close by and for far away, and the sections they are drawn in.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Seat { x: number; y: number; z: number; yaw: number }

/** Heights where the next deck begins. */
const DECKS = [11, 21];

/** Groups the seats by direction from the field, in `wedges`, and by deck. */
export function sections(seats: readonly Seat[], centre = 45, wedges = 32): Seat[][] {
  const out: Seat[][] = Array.from({ length: wedges * (DECKS.length + 1) }, () => []);
  for (const s of seats) {
    const turn = (Math.atan2(s.x, s.z - centre) / (2 * Math.PI) + 1) % 1;
    out[Math.floor(turn * wedges) * (DECKS.length + 1) + DECKS.filter((y) => s.y > y).length]!.push(s);
  }
  return out.filter((s) => s.length > 0);
}

type Geo = THREE.BufferGeometry;

function part(g: Geo, colour = '#ffffff'): Geo {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const c = new THREE.Color(colour), n = flat.attributes.position!.count;
  flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return flat;
}

/** A box without its bottom, which nobody sees. */
function box(w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): Geo {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  for (const k of ['position', 'normal']) {
    const a = g.attributes[k]!.array as Float32Array; // faces in the order +x -x +y -y +z -z, 6 corners each
    g.setAttribute(k, new THREE.Float32BufferAttribute([...a.slice(0, 54), ...a.slice(72)], 3));
  }
  g.deleteAttribute('uv');
  return part(g.rotateX(tilt).translate(x, y, z));
}

export function seatGeometry(near: boolean): Geo {
  const parts = [box(0.46, 0.06, 0.42, 0, 0.42, 0.02), box(0.46, 0.48, 0.05, 0, 0.67, -0.21, near ? -0.12 : 0)];
  if (near) for (const x of [-0.26, 0.26]) parts.push(box(0.04, 0.04, 0.36, x, 0.62, 0.0), box(0.035, 0.6, 0.06, x, 0.3, -0.12));
  return mergeGeometries(parts)!;
}

/** White parts take the shirt's colour. */
export function fanGeometry(near: boolean): Geo {
  const skin = '#d9a883';
  if (!near) return mergeGeometries([box(0.4, 0.56, 0.26, 0, 0.78, 0), part(new THREE.OctahedronGeometry(0.135).translate(0, 1.2, 0.02), skin)])!;
  const arm = (side: number) => part(new THREE.CapsuleGeometry(0.05, 0.26, 2, 6).rotateX(-0.5).translate(side * 0.2, 0.75, 0.07));
  return mergeGeometries([
    part(new THREE.CapsuleGeometry(0.16, 0.28, 3, 9).scale(1.2, 1, 0.8).translate(0, 0.78, 0)), arm(1), arm(-1),
    part(new THREE.CapsuleGeometry(0.085, 0.3, 2, 6).rotateX(Math.PI / 2).scale(2.0, 1, 1).translate(0, 0.52, 0.22), '#39424f'), // lap
    part(new THREE.SphereGeometry(0.1, 9, 7).scale(0.95, 1.15, 1).translate(0, 1.19, 0.02), skin),
    part(new THREE.SphereGeometry(0.108, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.21, 0.0), '#4a3626'), // hair or cap
  ])!;
}
