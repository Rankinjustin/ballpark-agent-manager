// Seating bowl, outfield wall and scoreboard frame, generated from the field boundary. Styled after the
// Milwaukee park: four decks foul pole to foul pole, two bleacher tiers in the outfield, green seats.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Landmarks } from './Landmarks';
import { WALL_H, profile, ringFromBoundary, type Ring, type Seg } from './bowlProfile';
import { Roof } from './Roof';
import { ScoreboardText } from './Scoreboard';
import { SCOREBOARD } from './layout';
import { CREAM, GOLD, NAVY, facadeTexture, fenceTexture, ledTexture, netTexture, ribbonTexture, rng } from './textures';

const SEG_COLOR: Record<Seg, THREE.Color> = {
  wall: new THREE.Color(NAVY),
  tread: new THREE.Color('#9a9c9c'),
  riser: new THREE.Color('#7e8282'),
  fascia: new THREE.Color(NAVY),
  suite: new THREE.Color('#26343c'), // club-level suite glass
  facade: new THREE.Color('#9a5a43'), // brick
  roofline: new THREE.Color('#c9ced6'),
};
const EYE_COLOR = new THREE.Color('#14261c');

interface Bowl {
  geometry: THREE.BufferGeometry;
  seats: { x: number; y: number; z: number; yaw: number }[];
  fasciaRibbon: THREE.BufferGeometry;
}

function buildBowl(ring: Ring[]): Bowl {
  const profs = ring.map(profile);
  const n = ring.length, m = profs[0]!.length;
  const pos: number[] = [], col: number[] = [];
  const P = (i: number, j: number): [number, number, number] => {
    const r = ring[i % n]!, p = profs[i % n]![j]!;
    return [r.x + r.nx * p.off, p.y, r.z + r.nz * p.off];
  };
  const tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m - 1; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      const seg = profs[i]![j + 1]!.seg;
      tmp.copy(SEG_COLOR[seg]);
      const eye = Math.max(ring[i]!.eye, ring[(i + 1) % n]!.eye);
      if (eye > 0 && profs[i]![j + 1]!.off < 31) tmp.lerp(EYE_COLOR, eye);
      for (let v = 0; v < 6; v++) col.push(tmp.r, tmp.g, tmp.b);
    }
    // Field wall face (from the ground up to the wall top).
    const a0 = P(i, 0), b0 = P(i + 1, 0);
    pos.push(a0[0], 0, a0[2], b0[0], 0, b0[2], ...b0, a0[0], 0, a0[2], ...b0, ...a0);
    for (let v = 0; v < 6; v++) col.push(SEG_COLOR.wall.r, SEG_COLOR.wall.g, SEG_COLOR.wall.b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.computeVertexNormals();

  // Seats along each seat row, every 0.58 m, with an aisle every 14 seats.
  const seats: Bowl['seats'] = [];
  for (let j = 0; j < m; j++) {
    if (!profs[0]![j]!.seatRow) continue;
    let carry = 0, count = 0;
    for (let i = 0; i < n; i++) {
      const r0 = ring[i]!, r1 = ring[(i + 1) % n]!;
      if (i === n - 1 && r0.kind !== r1.kind) continue;
      const p0 = profs[i]![j]!, p1 = profs[(i + 1) % n]![j]!;
      const off0 = p0.off - 0.42, off1 = p1.off - 0.42;
      const x0 = r0.x + r0.nx * off0, z0 = r0.z + r0.nz * off0;
      const x1 = r1.x + r1.nx * off1, z1 = r1.z + r1.nz * off1;
      const len = Math.hypot(x1 - x0, z1 - z0);
      let s = carry;
      while (s < len) {
        const u = s / len;
        count++;
        const eye = Math.max(r0.eye, r1.eye);
        if (count % 15 !== 0 && eye < 0.05 && Math.min(p0.w ?? 1, p1.w ?? 1) >= 0.6) {
          const nx = r0.nx + (r1.nx - r0.nx) * u, nz = r0.nz + (r1.nz - r0.nz) * u;
          seats.push({
            x: x0 + (x1 - x0) * u, y: p0.y + (p1.y - p0.y) * u, z: z0 + (z1 - z0) * u, yaw: Math.atan2(-nx, -nz),
          });
        }
        s += 0.58;
      }
      carry = s - len;
    }
  }

  // Ribbon board on the upper-deck fascia.
  const jf = profs[0]!.findIndex((p) => p.seg === 'fascia');
  const rp: number[] = [], ruv: number[] = [];
  let u = 0;
  for (let i = 0; i < n; i++) {
    const a = P(i, jf - 1), b = P(i + 1, jf - 1), a2 = P(i, jf), b2 = P(i + 1, jf);
    const shrink = (lo: number[], hi: number[]): [number[], number[]] => {
      const h = hi[1]! - lo[1]!;
      return [[lo[0]! - 0.03, lo[1]! + h * 0.22, lo[2]!], [hi[0]!, hi[1]! - h * 0.22, hi[2]!]];
    };
    const [al, ah] = shrink(a, a2), [bl, bh] = shrink(b, b2);
    const step = Math.hypot(b[0] - a[0], b[2] - a[2]) / 30;
    // Push slightly toward the field so it sits in front of the fascia.
    const r0 = ring[i]!, r1 = ring[(i + 1) % n]!;
    const pushA = (v: number[]) => [v[0]! - r0.nx * 0.05, v[1]!, v[2]! - r0.nz * 0.05];
    const pushB = (v: number[]) => [v[0]! - r1.nx * 0.05, v[1]!, v[2]! - r1.nz * 0.05];
    rp.push(...pushA(al), ...pushB(bl), ...pushB(bh), ...pushA(al), ...pushB(bh), ...pushA(ah));
    ruv.push(u, 0, u + step, 0, u + step, 1, u, 0, u + step, 1, u, 1);
    u += step;
  }
  const fasciaRibbon = new THREE.BufferGeometry();
  fasciaRibbon.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  fasciaRibbon.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2));
  fasciaRibbon.computeVertexNormals();
  return { geometry, seats, fasciaRibbon };
}

/** Outer wall: brick with tall arched windows under a navy and gold cornice, wrapped around the bowl. */
function Facade({ ring }: { ring: Ring[] }) {
  const { geo, tex } = useMemo(() => {
    const n = ring.length;
    const p: number[] = [], uv: number[] = [];
    let u = 0;
    const outer = (i: number): [number, number, number] => {
      const r = ring[i % n]!, pr = profile(r), last = pr[pr.length - 1]!, top = pr[pr.length - 2]!;
      return [r.x + r.nx * (last.off + 0.05), top.y, r.z + r.nz * (last.off + 0.05)];
    };
    for (let i = 0; i < n; i++) {
      const a = outer(i), b = outer(i + 1);
      const du = Math.hypot(b[0] - a[0], b[2] - a[2]) / 16;
      p.push(a[0], 0, a[2], b[0], 0, b[2], b[0], b[1], b[2], a[0], 0, a[2], b[0], b[1], b[2], a[0], a[1], a[2]);
      uv.push(u, 0, u + du, 0, u + du, 1, u, 0, u + du, 1, u, 1);
      u += du;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return { geo: g, tex: facadeTexture() };
  }, [ring]);
  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial map={tex} roughness={0.9} side={THREE.DoubleSide} />
    </mesh>
  );
}

function seatGeometry(): THREE.BufferGeometry {
  const pan = new THREE.BoxGeometry(0.46, 0.06, 0.42).translate(0, 0.42, 0.02);
  const back = new THREE.BoxGeometry(0.46, 0.48, 0.06).translate(0, 0.66, -0.2);
  const g = mergeGeometries([pan.toNonIndexed(), back.toNonIndexed()].map((x) => { x.deleteAttribute('uv'); return x; }))!;
  return g;
}

function fanGeometry(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(0.4, 0.55, 0.26).translate(0, 0.78, 0.0).toNonIndexed();
  const head = new THREE.IcosahedronGeometry(0.12, 0).translate(0, 1.18, 0.02);
  // Head colour comes from a per-vertex tint so a single instance colour can tint only the shirt.
  const tint = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const a = new Float32Array(g.attributes.position!.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return g;
  };
  return mergeGeometries([tint(body, new THREE.Color(1, 1, 1)), tint(head, new THREE.Color('#e0b48e'))])!;
}

const SHIRTS = [NAVY, NAVY, NAVY, GOLD, GOLD, CREAM, '#ffffff', '#6e7783', '#2f5fa8', '#b8292f'];

function Seats({ seats }: { seats: Bowl['seats'] }) {
  const seatRef = useRef<THREE.InstancedMesh>(null);
  const fanRef = useRef<THREE.InstancedMesh>(null);
  const { seatGeo, fanGeo, seatMat, fanMat, fans } = useMemo(() => {
    const r = rng(42);
    const fansIdx: number[] = [];
    seats.forEach((_, i) => { if (r() < 0.24) fansIdx.push(i); });
    return {
      seatGeo: seatGeometry(),
      fanGeo: fanGeometry(),
      seatMat: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }),
      fanMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
      fans: fansIdx,
    };
  }, [seats]);

  useLayoutEffect(() => {
    const sm = seatRef.current, fm = fanRef.current;
    if (!sm || !fm) return;
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    // Dark green seats, as in the Milwaukee park.
    const seatGreen = new THREE.Color('#1e5a3a'), seatDeep = new THREE.Color('#174a2f');
    const r = rng(9);
    seats.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z);
      o.rotation.set(0, s.yaw, 0);
      o.updateMatrix();
      sm.setMatrixAt(i, o.matrix);
      sm.setColorAt(i, c.copy(r() < 0.5 ? seatGreen : seatDeep));
    });
    fans.forEach((si, k) => {
      const s = seats[si]!;
      o.position.set(s.x, s.y - 0.12, s.z);
      o.rotation.set(0, s.yaw + (r() - 0.5) * 0.5, 0);
      o.scale.setScalar(0.92 + r() * 0.16);
      o.updateMatrix();
      fm.setMatrixAt(k, o.matrix);
      fm.setColorAt(k, c.set(SHIRTS[Math.floor(r() * SHIRTS.length)]!));
    });
    sm.instanceMatrix.needsUpdate = true;
    fm.instanceMatrix.needsUpdate = true;
    if (sm.instanceColor) sm.instanceColor.needsUpdate = true;
    if (fm.instanceColor) fm.instanceColor.needsUpdate = true;
    sm.computeBoundingSphere();
    fm.computeBoundingSphere();
  }, [seats, fans]);

  return (
    <>
      <instancedMesh ref={seatRef} args={[seatGeo, seatMat, seats.length]} receiveShadow />
      <instancedMesh ref={fanRef} args={[fanGeo, fanMat, fans.length]} />
    </>
  );
}

/** Outfield fence padding strip with distance markers. */
function FenceWall({ ring }: { ring: Ring[] }) {
  const { geo, tex } = useMemo(() => {
    const fence = ring.filter((r) => r.kind === 'fence');
    const lens = [0];
    for (let i = 1; i < fence.length; i++) {
      lens.push(lens[i - 1]! + Math.hypot(fence[i]!.x - fence[i - 1]!.x, fence[i]!.z - fence[i - 1]!.z));
    }
    const total = lens[lens.length - 1]!;
    const H = WALL_H;
    const p: number[] = [], uv: number[] = [];
    for (let i = 0; i < fence.length - 1; i++) {
      const a = fence[i]!, b = fence[i + 1]!;
      // Inset slightly so the strip sits in front of the bowl's wall face.
      const ax = a.x - a.nx * 0.04, az = a.z - a.nz * 0.04, bx = b.x - b.nx * 0.04, bz = b.z - b.nz * 0.04;
      const ua = lens[i]! / total, ub = lens[i + 1]! / total;
      p.push(ax, 0, az, bx, 0, bz, bx, H, bz, ax, 0, az, bx, H, bz, ax, H, az);
      uv.push(ua, 0, ub, 0, ub, 1, ua, 0, ub, 1, ua, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const markerAt = (th: number) => {
      // u of the fence point closest to angle th
      let best = 0, bd = Infinity;
      fence.forEach((f, i) => { const d = Math.abs(f.theta - th); if (d < bd) { bd = d; best = i; } });
      return lens[best]! / total;
    };
    // The park's posted distances in feet: left-field line, left-centre, centre, right-centre, right-field line.
    const markers = ([[Math.PI / 4, '344'], [Math.PI / 8, '371'], [0, '400'], [-Math.PI / 8, '374'],
      [-Math.PI / 4, '345']] as const).map(([th, label]) => ({ u: markerAt(th), label }));
    return { geo: g, tex: fenceTexture(markers) };
  }, [ring]);
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial map={tex} roughness={0.85} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Netting behind home plate and the foul-wall railing. */
function Backstop({ ring }: { ring: Ring[] }) {
  const { geo, mat, rail } = useMemo(() => {
    const pts = ring.filter((r) => r.kind === 'backstop' || (r.kind === 'foul' && Math.hypot(r.x, r.z) < 45));
    const p: number[] = [], uv: number[] = [];
    let u = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      if (Math.hypot(b.x - a.x, b.z - a.z) > 8) continue; // skip the seam between the two sides
      const du = Math.hypot(b.x - a.x, b.z - a.z) / 0.6;
      p.push(a.x, 1.25, a.z, b.x, 1.25, b.z, b.x, 9, b.z, a.x, 1.25, a.z, b.x, 9, b.z, a.x, 9, a.z);
      uv.push(u, 0, u + du, 0, u + du, 13, u, 0, u + du, 13, u, 13);
      u += du;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const t = netTexture();
    const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      opacity: 0.55, roughness: 1 });
    // Rail along all foul walls.
    const railPts = ring.filter((r) => r.kind !== 'fence').map((r) => new THREE.Vector3(r.x, 1.32, r.z));
    const curve = new THREE.CatmullRomCurve3(railPts);
    return { geo: g, mat: m, rail: new THREE.TubeGeometry(curve, 200, 0.04, 6, false) };
  }, [ring]);
  return (
    <>
      <mesh geometry={geo} material={mat} />
      <mesh geometry={rail}><meshStandardMaterial color={GOLD} metalness={0.5} roughness={0.35} /></mesh>
    </>
  );
}

function Scoreboard() {
  const { face } = useMemo(() => ({ face: ledTexture(1024, 400, 8) }), []);
  const { position: [x, y, z], width: w, height: h } = SCOREBOARD;
  return (
    <group position={[x, y, z]} rotation-y={Math.PI}>
      <mesh position={[0, 0, 0.6]} castShadow>
        <boxGeometry args={[w + 2.4, h + 2.4, 1.2]} />
        <meshStandardMaterial color={NAVY} roughness={0.5} />
      </mesh>
      {/* Gold frame. */}
      {[[0, h / 2 + 0.9, w + 2.6, 0.6], [0, -h / 2 - 0.9, w + 2.6, 0.6], [w / 2 + 0.9, 0, 0.6, h + 2.4],
        [-w / 2 - 0.9, 0, 0.6, h + 2.4]].map(([fx, fy, fw, fh], i) => (
        <mesh key={i} position={[fx!, fy!, -0.05]}>
          <boxGeometry args={[fw!, fh!, 0.3]} />
          <meshStandardMaterial color={GOLD} metalness={0.5} roughness={0.3} />
        </mesh>
      ))}
      <mesh position={[0, 0, -0.02]}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={face} toneMapped={false} side={THREE.BackSide} />
      </mesh>
      {/* Legs. */}
      {[-w / 3, w / 3].map((lx) => (
        <mesh key={lx} position={[lx, -h / 2 - y / 2, 0.6]} castShadow>
          <boxGeometry args={[1.6, y - h / 2, 1.6]} />
          <meshStandardMaterial color="#1b2f50" roughness={0.6} />
        </mesh>
      ))}
      <ScoreboardText />
    </group>
  );
}

function Ribbon({ geometry }: { geometry: THREE.BufferGeometry }) {
  const tex = useMemo(() => {
    const t = ribbonTexture();
    t.repeat.set(1, 1);
    return t;
  }, []);
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial map={tex} emissive="#ffffff" emissiveMap={tex} emissiveIntensity={0.7}
        side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Dev-only handle on the orbit controls, so screenshot scripts can frame the camera. */
function DevControlsHandle() {
  const controls = useThree((s) => s.controls);
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __controls: controls });
  }, [controls]);
  return null;
}

export function Stadium() {
  const { ring, bowl } = useMemo(() => {
    const ring = ringFromBoundary();
    return { ring, bowl: buildBowl(ring) };
  }, []);
  const bowlMat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85,
    side: THREE.DoubleSide }), []);
  return (
    <group>
      <DevControlsHandle />
      <mesh geometry={bowl.geometry} material={bowlMat} castShadow receiveShadow />
      <Seats seats={bowl.seats} />
      <Ribbon geometry={bowl.fasciaRibbon} />
      <Facade ring={ring} />
      <FenceWall ring={ring} />
      <Backstop ring={ring} />
      <Roof />
      <Landmarks ring={ring} />
      <Scoreboard />
      {/* Plaza and parking outside the bowl. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.05, 60]} receiveShadow>
        <circleGeometry args={[700, 64]} />
        <meshStandardMaterial color="#5d6a58" roughness={1} />
      </mesh>
    </group>
  );
}
