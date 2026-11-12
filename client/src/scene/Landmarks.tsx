// Outfield and exterior landmarks of the Milwaukee park, built from code: the glass window wall under the roof
// track, the left-field chalet and yellow slide (no figure, no lettering), the right-field LED board and the brick
// rotunda with its clock behind home plate.
import { useMemo } from 'react';
import * as THREE from 'three';
import { profile, type ProfilePt, type Ring } from './bowlProfile';
import { PANEL_HALF, PIVOT, R_OUT, STEEL, TRACK_Y } from './Roof';
import { CREAM, GOLD, NAVY, facadeTexture, sideBoardTexture, windowWallTexture } from './textures';

/** Angular half-extent of the window wall about the roof pivot (to the outer edge of the stacked panels). */
const WALL_HALF = 7 * PANEL_HALF + 0.05;

function WindowWall() {
  const { geo, mat } = useMemo(() => {
    const n = 96, top = TRACK_Y - 3, bay = 12;
    const p: number[] = [], uv: number[] = [];
    for (let i = 0; i < n; i++) {
      const a0 = -WALL_HALF + (2 * WALL_HALF * i) / n, a1 = -WALL_HALF + (2 * WALL_HALF * (i + 1)) / n;
      const x0 = PIVOT[0] + R_OUT * Math.sin(a0), z0 = PIVOT[1] + R_OUT * Math.cos(a0);
      const x1 = PIVOT[0] + R_OUT * Math.sin(a1), z1 = PIVOT[1] + R_OUT * Math.cos(a1);
      const u0 = (R_OUT * (a0 + WALL_HALF)) / bay, u1 = (R_OUT * (a1 + WALL_HALF)) / bay;
      p.push(x0, 0, z0, x1, 0, z1, x1, top, z1, x0, 0, z0, x1, top, z1, x0, top, z0);
      uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return {
      geo: g,
      mat: new THREE.MeshStandardMaterial({ map: windowWallTexture(), transparent: true, metalness: 0.3,
        roughness: 0.25, side: THREE.DoubleSide }),
    };
  }, []);
  return <mesh geometry={geo} material={mat} receiveShadow />;
}

/** Height of the stands' surface at distance `off` from the field wall. */
function surfaceAt(prof: ProfilePt[], off: number): number {
  let y = prof[0]!.y;
  for (let i = 0; i < prof.length - 1; i++) {
    const p = prof[i]!;
    if (p.off > off) break;
    if (p.y > y) y = p.y;
  }
  return y;
}

function nearestFence(ring: Ring[], theta: number): Ring {
  let best = ring[0]!, bd = Infinity;
  for (const r of ring) {
    if (r.kind !== 'fence') continue;
    const d = Math.abs(r.theta - theta);
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}

/** Local frame at a fence point: origin on the field wall, +z out from the field. */
function standsFrame(r: Ring): { position: [number, number, number]; yaw: number } {
  return { position: [r.x, 0, r.z], yaw: Math.atan2(r.nx, r.nz) };
}

/** Left-field chalet on the back of the bleachers, with a yellow slide down to a landing pad. */
function ChaletAndSlide({ ring }: { ring: Ring[] }) {
  const r = useMemo(() => nearestFence(ring, 0.5), [ring]);
  const { position, yaw } = standsFrame(r);
  const built = useMemo(() => {
    const prof = profile(r);
    const roofline = prof[prof.length - 2]!;
    const deckOff = roofline.off - 2.5, topY = roofline.y;
    const endOff = 25.5, endY = surfaceAt(prof, endOff) + 0.9;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.8, topY + 1.6, deckOff - 3.2),
      new THREE.Vector3(4.5, topY - 0.2, deckOff - 5.5),
      new THREE.Vector3(1.0, topY - 2.0, deckOff - 8.0),
      new THREE.Vector3(-3.5, endY + 1.4, endOff + 2.5),
      new THREE.Vector3(-1.5, endY + 0.3, endOff + 0.3),
      new THREE.Vector3(0.5, endY, endOff - 0.8),
    ]);
    const posts = [0.25, 0.45, 0.65, 0.85].map((u) => {
      const p = curve.getPointAt(u);
      return { x: p.x, z: p.z, y0: surfaceAt(prof, p.z), y1: p.y - 0.6 };
    });
    const gable = new THREE.Shape();
    gable.moveTo(-3.3, 0); gable.lineTo(0, 2.4); gable.lineTo(3.3, 0); gable.closePath();
    return {
      slide: new THREE.TubeGeometry(curve, 80, 0.75, 10, false),
      posts, deckOff, topY, endOff, endY,
      roofGeo: new THREE.ExtrudeGeometry(gable, { depth: 5.4, bevelEnabled: false }).translate(0, 0, -2.7),
    };
  }, [r]);
  const { slide, posts, deckOff, topY, endOff, endY, roofGeo } = built;
  return (
    <group position={position} rotation-y={yaw}>
      {/* Deck on the back of the bleachers. */}
      <mesh position={[0, topY + 0.25, deckOff]} castShadow receiveShadow>
        <boxGeometry args={[9, 0.5, 7]} />
        <meshStandardMaterial color="#6b4a2e" roughness={0.8} />
      </mesh>
      {/* Chalet: timber walls, white trim, steep gable roof, balcony facing the field. */}
      <group position={[0, topY + 0.5, deckOff + 0.8]}>
        <mesh position={[0, 1.8, 0]} castShadow>
          <boxGeometry args={[5.6, 3.6, 4.6]} />
          <meshStandardMaterial color="#8a5a33" roughness={0.75} />
        </mesh>
        <mesh geometry={roofGeo} position={[0, 3.6, 0]} rotation-y={Math.PI / 2} castShadow>
          <meshStandardMaterial color="#3a5a46" roughness={0.6} />
        </mesh>
        <mesh position={[0, 3.62, -2.32]}>
          <boxGeometry args={[5.9, 0.18, 0.12]} />
          <meshStandardMaterial color={CREAM} />
        </mesh>
        {/* One wide window band (field side) and a door on the side wall. */}
        <mesh position={[0, 2.2, -2.32]}>
          <boxGeometry args={[4.2, 0.9, 0.06]} />
          <meshStandardMaterial color="#f6e7b0" emissive="#f6d77a" emissiveIntensity={0.35} />
        </mesh>
        {[-1.05, 0, 1.05].map((x) => (
          <mesh key={x} position={[x, 2.2, -2.37]}>
            <boxGeometry args={[0.1, 0.95, 0.06]} />
            <meshStandardMaterial color={CREAM} />
          </mesh>
        ))}
        <mesh position={[2.82, 1.0, 0.6]}>
          <boxGeometry args={[0.06, 2.0, 1.1]} />
          <meshStandardMaterial color="#3b2616" />
        </mesh>
        <mesh position={[0, 0.55, -3.2]}>
          <boxGeometry args={[5.6, 0.1, 1.6]} />
          <meshStandardMaterial color="#6b4a2e" />
        </mesh>
        <mesh position={[0, 1.05, -3.95]}>
          <boxGeometry args={[5.6, 0.9, 0.08]} />
          <meshStandardMaterial color={CREAM} />
        </mesh>
      </group>
      <mesh geometry={slide} castShadow>
        <meshStandardMaterial color={GOLD} roughness={0.35} metalness={0.1} />
      </mesh>
      {posts.map((p, i) => (
        <mesh key={i} position={[p.x, (p.y0 + p.y1) / 2, p.z]}>
          <cylinderGeometry args={[0.12, 0.12, Math.max(0.1, p.y1 - p.y0), 8]} />
          <meshStandardMaterial color={STEEL} metalness={0.4} roughness={0.5} />
        </mesh>
      ))}
      {/* Landing pad at the bottom of the slide. */}
      <mesh position={[0.5, endY - 0.6, endOff - 1.8]} receiveShadow>
        <cylinderGeometry args={[2.2, 2.2, 0.4, 24]} />
        <meshStandardMaterial color={CREAM} roughness={0.6} />
      </mesh>
    </group>
  );
}

/** LED board above the right-field bleachers. */
function RightFieldBoard({ ring }: { ring: Ring[] }) {
  const r = useMemo(() => nearestFence(ring, -0.5), [ring]);
  const { position, yaw } = standsFrame(r);
  const { tex, off, y } = useMemo(() => {
    const prof = profile(r);
    const roofline = prof[prof.length - 2]!;
    return { tex: sideBoardTexture(), off: roofline.off - 0.5, y: roofline.y + 7 };
  }, [r]);
  const W = 24, H = 10;
  return (
    <group position={position} rotation-y={yaw}>
      <group position={[0, y, off]}>
        <mesh position={[0, 0, 0.5]} castShadow>
          <boxGeometry args={[W + 1.4, H + 1.4, 1]} />
          <meshStandardMaterial color={NAVY} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0, -0.02]} rotation-y={Math.PI}>
          <planeGeometry args={[W, H]} />
          <meshBasicMaterial map={tex} toneMapped={false} />
        </mesh>
        {[-W / 3, W / 3].map((x) => (
          <mesh key={x} position={[x, -H / 2 - 3.5, 0.5]}>
            <boxGeometry args={[1, 7, 1]} />
            <meshStandardMaterial color={STEEL} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Brick rotunda at the home-plate gate, under the roof pivot, with a clock on its outer face. */
function Rotunda() {
  const { brick, hand } = useMemo(() => {
    const t = facadeTexture();
    t.repeat.set(4, 1);
    return { brick: t, hand: new THREE.MeshStandardMaterial({ color: '#1b1b1b' }) };
  }, []);
  const R = 10, H = 30;
  return (
    <group position={[0, 0, -86]}>
      <mesh position={[0, H / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[R, R, H, 32, 1]} />
        <meshStandardMaterial map={brick} roughness={0.9} />
      </mesh>
      <mesh position={[0, H, 0]} castShadow>
        <sphereGeometry args={[R + 0.4, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={STEEL} metalness={0.4} roughness={0.5} />
      </mesh>
      <group position={[0, H - 4, -R - 0.05]} rotation-y={Math.PI}>
        <mesh>
          <circleGeometry args={[3, 32]} />
          <meshStandardMaterial color={CREAM} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0, -0.02]}>
          <ringGeometry args={[3, 3.4, 32]} />
          <meshStandardMaterial color={GOLD} metalness={0.5} roughness={0.3} side={THREE.DoubleSide} />
        </mesh>
        <mesh material={hand} position={[0.55, 0.7, 0.05]} rotation-z={-0.65}>
          <boxGeometry args={[0.25, 1.9, 0.05]} />
        </mesh>
        <mesh material={hand} position={[-0.9, -0.4, 0.05]} rotation-z={1.15}>
          <boxGeometry args={[0.2, 2.2, 0.05]} />
        </mesh>
      </group>
    </group>
  );
}

export function Landmarks({ ring }: { ring: Ring[] }) {
  return (
    <group>
      <WindowWall />
      <ChaletAndSlide ring={ring} />
      <RightFieldBoard ring={ring} />
      <Rotunda />
    </group>
  );
}
