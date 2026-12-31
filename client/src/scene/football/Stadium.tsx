// The stadium around the field, after the one in Green Bay as it is in 2026: one deep bowl of metal benches with yellow stairs, green
// buildings with glass fronts on three sides, and in the south two upper decks with the big board between them.
import { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Crowd } from '../Crowd';
import type { Seat } from '../crowdParts';
import { wallMaterial } from '../photos';
import { ScoreboardText } from '../Scoreboard';
import { ledTexture } from '../textures';
import { WALL_H, wallRing, type RingPt } from './layout';
import { glassTexture, GOLD, GREEN, logoPanel, nameBand, outerWall, signTexture, STEEL } from './paint';
import { band, sweep, type Pt } from './sweep';

const RISER = '#6b7072', TREAD = '#85898a', DARK = '#1d2b26', WALL = '#4f7f69', ROOF = '#c3c8c8', RAIL = '#d9a320';
const ROWS = 50;
/** Where the bowl ends and the buildings begin, and how high that is. */
const TOP = 50.4, TOP_Y = 26;

/** The bowl: 50 rows, a walkway behind a yellow rail, 8 more rows. It gets a little steeper toward the top. */
function bowl(): Pt[] {
  const pts: Pt[] = [{ off: 0, y: 0, colour: WALL }, { off: 0, y: WALL_H, colour: '#33604d' }, { off: 1.2, y: WALL_H, colour: TREAD }];
  let off = 1.2, y = WALL_H;
  const row = (rise: number, tread: number) => {
    y += rise; pts.push({ off, y, colour: RISER });
    off += tread; pts.push({ off, y, colour: TREAD, row: 'bench' });
  };
  for (let i = 0; i < ROWS; i++) row(0.3 + 0.15 * (i / ROWS), 0.78);
  y += 0.9; pts.push({ off, y, colour: RAIL });
  off += 2.2; pts.push({ off, y, colour: TREAD });
  for (let i = 0; i < 8; i++) row(0.5, 0.85);
  pts.push({ off: TOP, y, colour: TREAD });
  return pts;
}

/** The buildings in the west, north and east; the sides are one storey higher than the north. */
function building(r: RingPt): Pt[] {
  const side = THREE.MathUtils.smoothstep(Math.abs(r.nx), 0.72, 0.86);
  const pts: Pt[] = [{ off: TOP, y: 0, colour: STEEL }];
  let y = 0;
  const up = (to: number, colour: string, out = 0, tex?: string) => { y += to; pts.push({ off: TOP + out, y, colour, tex }); };
  up(TOP_Y - 1, DARK); up(1.8, WALL); up(3.4, STEEL, 0, 'glass'); up(0.5, WALL, -0.5); up(1.5, WALL, -0.5, 'names'); up(0.4, WALL, -0.5);
  up(3.2, STEEL, 0, 'glass'); up(1.4, WALL); up(3.6 * side, STEEL, 0, 'glass'); up(1.6 * side + 0.05, WALL);
  pts.push({ off: TOP + 15, y, colour: ROOF }, { off: TOP + 15, y: 0, colour: STEEL, tex: 'outside' });
  return pts;
}

/** The two decks on either side of the board. */
function decks(): Pt[] {
  const pts: Pt[] = [{ off: TOP, y: 0, colour: STEEL }, { off: TOP, y: TOP_Y + 1, colour: DARK }, { off: TOP, y: TOP_Y + 2.2, colour: STEEL }];
  let off = TOP, y = TOP_Y + 2.2;
  const rows = (n: number, rise: number) => { for (let i = 0; i < n; i++) {
    y += rise; pts.push({ off, y, colour: '#3b423f' });
    off += 0.85; pts.push({ off, y, colour: '#4c5350', row: 'chair' });
  } };
  rows(8, 0.5);
  y += 4.2; pts.push({ off, y, colour: DARK });
  off -= 4; pts.push({ off, y, colour: DARK });
  y += 1.4; pts.push({ off, y, colour: STEEL });
  rows(19, 0.68);
  y += 3.4; pts.push({ off, y, colour: DARK });
  off -= 3; pts.push({ off, y: y + 0.4, colour: DARK });
  pts.push({ off, y: y + 1, colour: STEEL }, { off: off + 5, y: y + 0.6, colour: ROOF }, { off: off + 5, y: 0, colour: STEEL, tex: 'outside' });
  return pts;
}

/** Under the board: three short terraces, a glass front, and the years of the titles. */
const BLOCK_Y = TOP_Y + 21;
function block(): Pt[] {
  const pts: Pt[] = [{ off: 0, y: 0, colour: STEEL }, { off: 0, y: TOP_Y, colour: DARK }];
  let off = 0, y = TOP_Y;
  for (let level = 0; level < 3; level++) {
    y += 1.2; pts.push({ off, y, colour: STEEL });
    for (let i = 0; i < 4; i++) { y += 0.45; pts.push({ off, y, colour: '#3b423f' }); off += 0.85; pts.push({ off, y, colour: '#4c5350', row: 'chair' }); }
    y += 2; pts.push({ off, y, colour: DARK });
    off -= 2.4; pts.push({ off, y, colour: DARK });
  }
  y += 3; pts.push({ off, y, colour: STEEL, tex: 'glass' });
  pts.push({ off: off - 0.4, y, colour: STEEL }, { off: off - 0.4, y: BLOCK_Y, colour: STEEL, tex: 'titles' }, { off: off + 9, y: BLOCK_Y, colour: ROOF }, { off: off + 9, y: 0, colour: STEEL, tex: 'outside' });
  return pts;
}

const BLOCK_HALF = 28, BLOCK_Z = 113.5;
const BOARD = { width: 55, height: 14.6 };
const NAMES = ['TONY CANADEO', 'DON HUTSON', 'BART STARR', 'RAY NITSCHKE', 'REGGIE WHITE', 'BRETT FAVRE', 'CURLY LAMBEAU', 'VINCE LOMBARDI', 'FORREST GREGG', 'WILLIE DAVIS', 'JIM TAYLOR', 'PAUL HORNUNG'];
const TITLES = ['WORLD CHAMPIONS', '1929', '1930', '1931', '1936', '1939', '1944', '1961', '1962', '1965', '1966', '1967', '1996', '2010'];

/** Yellow boxes on the stairs, where people come out from under the stands. */
function exits(ring: readonly RingPt[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const box = (r: RingPt, w: number, h: number, d: number, off: number, y: number, colour: string) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), c = new THREE.Color(colour);
    g.rotateY(Math.atan2(r.nx, r.nz)).translate(r.x + r.nx * off, y, r.z + r.nz * off);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position!.count }, () => [c.r, c.g, c.b]).flat(), 3));
    parts.push(g);
  };
  ring.forEach((r, i) => { if (i % 6 === 3) { box(r, 3, 1.5, 3.4, 21.5, 11.1, RAIL); box(r, 2.2, 1.1, 0.1, 19.8, 11, '#111714'); } });
  return mergeGeometries(parts)!;
}

/** A steel tower with a bank of lamps, on the roof. */
function Lights({ at, yaw }: { at: [number, number, number]; yaw: number }) {
  return (
    <group position={at} rotation-y={yaw}>
      {[-3.6, 3.6].map((x) => <mesh key={x} position={[x, 5, 0]} castShadow><boxGeometry args={[0.5, 10, 0.5]} /><meshStandardMaterial color={STEEL} /></mesh>)}
      <mesh position={[0, 10.6, 0]} castShadow><boxGeometry args={[12, 2.6, 0.5]} /><meshStandardMaterial color="#4a5a52" /></mesh>
      {[-0.65, 0.65].map((y) => <mesh key={y} position={[0, 10.6 + y, 0.3]}><boxGeometry args={[11.4, 0.7, 0.15]} /><meshBasicMaterial color="#fffbe8" /></mesh>)}
    </group>
  );
}

/** The green cover over the players' tunnel in the southeast corner, on the slope of the stand. */
function TunnelCover({ at: r }: { at: RingPt }) {
  const map = useMemo(() => logoPanel(512, 1024, '#2c5a48', 0.62), []);
  return (
    <group position={[r.x + r.nx * 9, 5.9, r.z + r.nz * 9]} rotation-y={Math.atan2(-r.nx, -r.nz)}>
      <mesh rotation-x={-Math.PI / 2 + 0.41} castShadow receiveShadow><planeGeometry args={[7.5, 15]} /><meshStandardMaterial map={map} roughness={0.8} side={THREE.DoubleSide} /></mesh>
    </group>
  );
}

/** The south board; the one in the north is the same, further back. */
function Board({ y, z, yaw }: { y: number; z: number; yaw: number }) {
  const { face, sign, panel } = useMemo(() => ({ face: ledTexture(1024, 400, 8, '#0d1f18', 'rgba(110,170,130,0.16)'), sign: signTexture('LAMBEAU FIELD'), panel: logoPanel(384, 584, GREEN, 0.8) }), []);
  const { width: w, height: h } = BOARD, side = 9;
  return (
    <group position={[0, y, z]} rotation-y={yaw}>
      <mesh position={[0, 0, -1.2]} castShadow><boxGeometry args={[w + 1.2, h + 1.2, 2]} /><meshStandardMaterial color="#1c2b25" roughness={0.6} /></mesh>
      <mesh position={[0, 0, -0.1]}><planeGeometry args={[w - 2 * side, h]} /><meshBasicMaterial map={face} toneMapped={false} /></mesh>
      {[-1, 1].map((s) => <mesh key={s} position={[s * (w - side) / 2, 0, -0.08]}><planeGeometry args={[side, h]} /><meshBasicMaterial map={panel} toneMapped={false} /></mesh>)}
      <mesh position={[0, h / 2 + 2.4, -1]}><planeGeometry args={[27, 3.4]} /><meshBasicMaterial map={sign} transparent alphaTest={0.3} side={THREE.DoubleSide} /></mesh>
      <group position={[0, 0, -1.2]}><ScoreboardText width={w - 2 * side} height={h} colour={GOLD} /></group>
    </group>
  );
}

export function Stadium() {
  const parts = useMemo(() => {
    const ring = wallRing(), n = ring.length;
    // The south end, from where the wall turns toward it; the buildings stand around the rest.
    const south = ring.map((r) => r.nz > 0.62), first = south.indexOf(true), end = south.lastIndexOf(true);
    const rest = Array.from({ length: n - (end - first) + 1 }, (_, i) => ring[(end + i) % n]!);
    const clear = (r: RingPt) => Math.abs(r.x + r.nx * TOP) > BLOCK_HALF + 1.5;
    const west = ring.slice(first, end + 1).filter((r) => clear(r) && r.x < 0), east = ring.slice(first, end + 1).filter((r) => clear(r) && r.x > 0);
    const front: RingPt[] = Array.from({ length: 15 }, (_, i) => ({ x: -BLOCK_HALF + i * 4, z: BLOCK_Z, nx: 0, nz: 1 }));
    const stands = [sweep(ring, bowl, true, (i) => i % 3 === 0), sweep(rest, building, false), sweep(west, decks, false, (i) => i % 2 === 1),
      sweep(east, decks, false, (i) => i % 2 === 1), sweep(front, block, false, (i) => i % 4 === 1)];
    // Nobody sits where the tunnel cover lies.
    const corner = ring.reduce((a, r) => (r.x > 0 && r.z > 0 && Math.abs(r.nx - r.nz) < Math.abs(a.nx - a.nz) ? r : a), ring.find((r) => r.x > 0 && r.z > 0)!);
    const covered = (s: Seat) => {
      const dx = s.x - corner.x, dz = s.z - corner.z, up = dx * corner.nx + dz * corner.nz;
      return up > 1 && up < 17 && Math.abs(dx * corner.nz - dz * corner.nx) < 4.1;
    };
    const seats = (k: 'benches' | 'chairs'): Seat[] => stands.flatMap((s) => s[k]).filter((s) => !covered(s));
    const rail = new THREE.CatmullRomCurve3(ring.map((r) => new THREE.Vector3(r.x, WALL_H + 0.1, r.z)), true);
    return {
      stands, benches: seats('benches'), chairs: seats('chairs'), exits: exits(ring), rail: new THREE.TubeGeometry(rail, 272, 0.09, 6, true),
      names: band(rest, building, false, 'names', 96), titles: band(front, block, false, 'titles', 2 * BLOCK_HALF),
      glass: [band(rest, building, false, 'glass', 8), band(front, block, false, 'glass', 8)],
      outside: [band(rest, building, false, 'outside', 16), band(west, decks, false, 'outside', 16), band(east, decks, false, 'outside', 16), band(front, block, false, 'outside', 16)],
      lights: rest.filter((r) => Math.abs(r.nx) > 0.97 && [-38, 0, 38].some((z) => Math.abs(r.z - z) < 1.25)),
      corner,
      decks: [west, east].map((d) => d[Math.floor(d.length / 2)]!),
    };
  }, []);
  const mats = useMemo(() => ({
    wall: wallMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }, 0),
    outside: wallMaterial({ map: outerWall(), roughness: 0.9, side: THREE.DoubleSide }, 0),
    glass: new THREE.MeshStandardMaterial({ map: glassTexture(), roughness: 0.12, metalness: 0.55, side: THREE.DoubleSide }),
    names: new THREE.MeshStandardMaterial({ map: nameBand(NAMES, 96, 1.5), roughness: 0.7, side: THREE.DoubleSide }),
    titles: new THREE.MeshStandardMaterial({ map: nameBand(TITLES, 2 * BLOCK_HALF, 1.65, '#e9ece8'), roughness: 0.7, side: THREE.DoubleSide }),
  }), []);
  return (
    <group>
      {parts.stands.map((s, i) => <mesh key={i} geometry={s.geometry} material={mats.wall} castShadow receiveShadow />)}
      {parts.outside.map((g, i) => <mesh key={i} geometry={g} material={mats.outside} castShadow receiveShadow />)}
      {parts.glass.map((g, i) => <mesh key={i} geometry={g} material={mats.glass} />)}
      <mesh geometry={parts.exits} material={mats.wall} castShadow receiveShadow />
      <mesh geometry={parts.names} material={mats.names} />
      <mesh geometry={parts.titles} material={mats.titles} />
      <mesh geometry={parts.rail}><meshStandardMaterial color={GOLD} roughness={0.5} /></mesh>
      <Crowd seats={parts.benches} centre={0} near={9} wedges={56} chairs={false} shirts={SHIRTS} />
      <Crowd seats={parts.chairs} centre={0} near={9} shirts={SHIRTS} />
      {parts.lights.map((r, i) => <Lights key={i} at={[r.x + r.nx * (TOP + 3), TOP_Y + 16.4, r.z]} yaw={Math.atan2(-r.nx, -r.nz)} />)}
      {parts.decks.map((r, i) => <Lights key={i} at={[r.x + r.nx * (TOP + 17), TOP_Y + 21, r.z + r.nz * (TOP + 17)]} yaw={Math.atan2(-r.nx, -r.nz)} />)}
      <Board y={BLOCK_Y + 8.6} z={BLOCK_Z - 0.5} yaw={Math.PI} />
      <Board y={TOP_Y + 21.5} z={-118} yaw={0} />
      <TunnelCover at={parts.corner} />
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.05, 0]} receiveShadow><circleGeometry args={[700, 64]} /><meshStandardMaterial color="#62665f" roughness={1} /></mesh>
    </group>
  );
}
const SHIRTS = [GREEN, GREEN, GREEN, '#2d5a45', GOLD, GOLD, '#ffffff', '#f3eedf', '#59605c', '#2a2f2d', '#e07b22', '#7a8288'];
