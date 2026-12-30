import { useMemo } from 'react';
import * as THREE from 'three';
import {
  BULLPEN_MOUND_LOCAL, BULLPEN_PLATE_LOCAL, coachBoxLines, FIRST, MOUND, MOUND_HEIGHT,
  MOUND_RADIUS, ON_DECK, SECOND, THIRD, ZONES, fenceDistance, fieldBoundary, groundY, zoneToWorld, type Zone,
} from './layout';
import { CHALK, groundMaterial } from './photos';
import { GOLD, NAVY, toTexture } from './textures';

// Ground canvas covers x in [-X0, X0], z in [Z0, Z0 + SIZE].
const SIZE = 330;
const X0 = SIZE / 2;
const Z0 = -75;
const PX = 4096;

// What the map says is where; groundMaterial (photos.ts) reads it.
const CONCRETE = '#000000';
const GRASS = '#00cc00';
const MOWN = '#00ff00';
const DIRT = '#ff0000';
const TRACK = '#b30000';

function insetLoop(pts: { x: number; z: number }[], d: number): [number, number][] {
  // Pull each point toward the field by d along its averaged inward normal.
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n]!, b = pts[(i + 1) % n]!;
    let tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    let nx = -tz, nz = tx;
    if (nx * (p.x - 0) + nz * (p.z - 45) > 0) { nx = -nx; nz = -nz; }
    return [p.x + nx * d, p.z + nz * d];
  });
}

function pathLoop(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
  ctx.closePath();
}

function zoneRect(ctx: CanvasRenderingContext2D, z: Zone, lx: number, lz: number, w: number, d: number) {
  const pts: [number, number][] = [
    zoneToWorld(z, lx - w / 2, lz - d / 2), zoneToWorld(z, lx + w / 2, lz - d / 2),
    zoneToWorld(z, lx + w / 2, lz + d / 2), zoneToWorld(z, lx - w / 2, lz + d / 2),
  ];
  pathLoop(ctx, pts);
}

/** A map of the ground: clay, warning track, grass and its mowing, chalk. */
function paintField(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  const ctx = c.getContext('2d')!;
  const s = PX / SIZE;
  ctx.setTransform(s, 0, 0, s, X0 * s, -Z0 * s); // draw in metres

  // Concourse concrete everywhere outside the field.
  ctx.fillStyle = CONCRETE;
  ctx.fillRect(-X0, Z0, SIZE, SIZE);

  const boundary = fieldBoundary();
  const outer = boundary.map((p) => [p.x, p.z] as [number, number]);
  // Warning track, then grass inset from it.
  ctx.fillStyle = TRACK;
  pathLoop(ctx, outer);
  ctx.fill();
  const grassLoop = insetLoop(boundary, 4.6);
  ctx.save();
  pathLoop(ctx, grassLoop);
  ctx.clip();
  ctx.fillStyle = GRASS;
  ctx.fillRect(-X0, Z0, SIZE, SIZE);
  // Mowing: a diagonal checkerboard of light and dark passes.
  ctx.save();
  ctx.rotate(Math.PI / 4);
  const band = 6.1;
  for (let i = -60; i < 60; i++) {
    for (let j = -60; j < 60; j++) {
      if ((i + j) % 2 === 0) continue;
      ctx.fillStyle = MOWN;
      ctx.fillRect(i * band, j * band, band, band);
    }
  }
  ctx.restore();
  ctx.restore();

  // Infield dirt: radius 95 ft from the rubber, clipped a little past the foul lines.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, -3); ctx.lineTo(-80, 77); ctx.lineTo(80, 77); ctx.closePath();
  ctx.clip();
  ctx.fillStyle = DIRT;
  ctx.beginPath(); ctx.arc(MOUND[0], MOUND[1], 28.96, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Infield grass: the diamond inset from the base paths, rounded at second base.
  ctx.fillStyle = GRASS;
  const cx = 0, cz = SECOND[1] / 2;
  const half = SECOND[1] / 2 - 2.7;
  ctx.beginPath();
  ctx.moveTo(cx, cz - half); ctx.lineTo(cx - half, cz); ctx.lineTo(cx - 1.2, cz + half - 1.2);
  ctx.quadraticCurveTo(cx, cz + half + 0.4, cx + 1.2, cz + half - 1.2);
  ctx.lineTo(cx + half, cz); ctx.closePath();
  ctx.fill();
  // Mowing passes on the infield grass too.
  ctx.save();
  ctx.clip();
  ctx.rotate(Math.PI / 4);
  for (let i = -10; i < 10; i++) {
    if (i % 2) continue;
    ctx.fillStyle = MOWN;
    ctx.fillRect(i * 3, -40, 3, 80);
  }
  ctx.restore();
  // Cutouts: home circle, mound, bases.
  ctx.fillStyle = DIRT;
  ctx.beginPath(); ctx.arc(0, 0, 4.0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(MOUND[0], MOUND[1], MOUND_RADIUS, 0, Math.PI * 2); ctx.fill();
  for (const b of [FIRST, THIRD]) { ctx.beginPath(); ctx.arc(b[0], b[1], 3.0, 0, Math.PI * 2); ctx.fill(); }
  // Base paths from home to first and third.
  ctx.strokeStyle = DIRT;
  ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(FIRST[0], FIRST[1]); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(THIRD[0], THIRD[1]); ctx.stroke();

  // Dugout pad, bullpen dirt and cage turf.
  ctx.fillStyle = CONCRETE;
  zoneRect(ctx, ZONES.dugout, 0, 0, ZONES.dugout.w + 1, ZONES.dugout.d + 0.6);
  ctx.fill();
  ctx.fillStyle = TRACK;
  zoneRect(ctx, ZONES.bullpen, 0, 0, ZONES.bullpen.w, ZONES.bullpen.d);
  ctx.fill();
  ctx.fillStyle = GRASS;
  zoneRect(ctx, ZONES.bullpen, 1, 3.6, ZONES.bullpen.w - 2, 2.4);
  ctx.fill();
  ctx.fillStyle = DIRT;
  const bm = zoneToWorld(ZONES.bullpen, ...BULLPEN_MOUND_LOCAL);
  ctx.beginPath(); ctx.arc(bm[0], bm[1], MOUND_RADIUS, 0, Math.PI * 2); ctx.fill();
  zoneRect(ctx, ZONES.bullpen, (BULLPEN_MOUND_LOCAL[0] + BULLPEN_PLATE_LOCAL[0]) / 2, BULLPEN_MOUND_LOCAL[1], 18.4, 2.2);
  ctx.fill();
  const bp = zoneToWorld(ZONES.bullpen, ...BULLPEN_PLATE_LOCAL);
  ctx.beginPath(); ctx.arc(bp[0], bp[1], 2.4, 0, Math.PI * 2); ctx.fill();
  // Chalk dust under the strips of chalkGeometry, which are too thin to show from far away. Added to what is there.
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = '#0000ff';
  for (const { pts, width } of chalkLines()) {
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.stroke();
  }
  return c;
}

/** Every chalk line, with its width. */
function chalkLines(): { pts: [number, number][]; width: number }[] {
  const out: { pts: [number, number][]; width: number }[] = [];
  const line = (pts: [number, number][], width: number) => out.push({ pts, width });
  const lineLen = fenceDistance(Math.PI / 4) + 1;
  const lane = (t: number, off: number): [number, number] =>
    [-(t * Math.SQRT1_2) - off * Math.SQRT1_2, t * Math.SQRT1_2 - off * Math.SQRT1_2];
  for (const side of [-1, 1] as const) {
    line([[side * 0.6, 0.6], [side * lineLen * Math.SQRT1_2, lineLen * Math.SQRT1_2]], 0.1); // foul line
    const x = side * 0.98;
    line([[x - 0.61, -0.75], [x + 0.61, -0.75], [x + 0.61, 1.08], [x - 0.61, 1.08], [x - 0.61, -0.75]], 0.08); // batter's box
    // Coaches' boxes (OBR Diagram No. 1): open three-sided boxes in foul ground, level with first and third.
    line(coachBoxLines(side), 0.08);
  }
  line([[-0.55, -0.75], [-0.55, -3], [0.55, -3], [0.55, -0.75]], 0.08); // catcher's box
  line([lane(13.7, 0.91), lane(27.4, 0.91)], 0.08); // running lane, last 45 ft to first
  return out;
}

/** The chalk as thin strips just above the ground, so that it stays sharp close up. */
function chalkGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const { pts, width } of chalkLines()) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1]!, [bx, bz] = pts[i]!;
      const l = Math.hypot(bx - ax, bz - az), ux = ((bx - ax) / l) * (width / 2), uz = ((bz - az) / l) * (width / 2);
      // Half a width longer at both ends, so corners close.
      const p = (x: number, z: number, along: number, side: number) => pos.push(x + ux * along - uz * side, 0, z + uz * along + ux * side);
      p(ax, az, -1, -1); p(ax, az, -1, 1); p(bx, bz, 1, 1);
      p(ax, az, -1, -1); p(bx, bz, 1, 1); p(bx, bz, 1, -1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function moundGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 24; i++) {
    const rr = (MOUND_RADIUS * i) / 24;
    pts.push(new THREE.Vector2(rr, groundY(MOUND[0] + rr, MOUND[1]) + 0.005));
  }
  pts.push(new THREE.Vector2(MOUND_RADIUS + 0.05, 0));
  return new THREE.LatheGeometry(pts.reverse().map((p) => p), 48);
}

function homePlateShape(): THREE.Shape {
  const sh = new THREE.Shape();
  const w = 0.216;
  sh.moveTo(-w, 0.216); sh.lineTo(w, 0.216); sh.lineTo(w, 0); sh.lineTo(0, -0.216); sh.lineTo(-w, 0); sh.closePath();
  return sh;
}

export function Field() {
  const { ground, chalk, moundGeo, plateGeo } = useMemo(() => {
    const mask = toTexture(paintField(), { srgb: false });
    mask.anisotropy = 16;
    return {
      ground: groundMaterial({ mask, x0: X0, z0: Z0, size: SIZE }),
      chalk: chalkGeometry(),
      moundGeo: moundGeometry(),
      plateGeo: new THREE.ExtrudeGeometry(homePlateShape(), { depth: 0.03, bevelEnabled: false }),
    };
  }, []);

  const bm = zoneToWorld(ZONES.bullpen, ...BULLPEN_MOUND_LOCAL);
  const bp = zoneToWorld(ZONES.bullpen, ...BULLPEN_PLATE_LOCAL);
  const poles = [-1, 1].map((sx) => {
    const r = fenceDistance(Math.PI / 4);
    return [sx * r * Math.SQRT1_2, r * Math.SQRT1_2] as const;
  });

  return (
    <group>
      <mesh material={ground} rotation-x={-Math.PI / 2} position={[0, 0, Z0 + SIZE / 2]} receiveShadow>
        <planeGeometry args={[SIZE, SIZE]} />
      </mesh>
      <mesh geometry={chalk} position-y={0.012} receiveShadow>
        <meshStandardMaterial color={CHALK} roughness={1} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
      </mesh>
      {/* On-deck circles (OBR Diagram No. 1): navy with a gold ring. */}
      {ON_DECK.centers.map(([x, z], i) => (
        <group key={i} position={[x, 0.014, z]} rotation-x={-Math.PI / 2}>
          <mesh receiveShadow>
            <circleGeometry args={[ON_DECK.radius, 48]} />
            <meshStandardMaterial color={NAVY} roughness={0.9} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
          </mesh>
          <mesh receiveShadow>
            <ringGeometry args={[ON_DECK.radius - 0.08, ON_DECK.radius + 0.07, 48]} />
            <meshStandardMaterial color={GOLD} roughness={0.8} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
          </mesh>
        </group>
      ))}
      {/* Pitcher's mound with rubber. */}
      <mesh geometry={moundGeo} material={ground} position={[MOUND[0], 0, MOUND[1]]} receiveShadow />
      <mesh position={[MOUND[0], MOUND_HEIGHT + 0.02, MOUND[1]]} castShadow>
        <boxGeometry args={[0.61, 0.05, 0.15]} />
        <meshStandardMaterial color="#f4f4f0" />
      </mesh>
      <mesh geometry={moundGeo} material={ground} position={[bm[0], 0, bm[1]]} receiveShadow />
      <mesh position={[bm[0], MOUND_HEIGHT + 0.02, bm[1]]} rotation-y={ZONES.bullpen.yaw + Math.PI / 2}>
        <boxGeometry args={[0.61, 0.05, 0.15]} />
        <meshStandardMaterial color="#f4f4f0" />
      </mesh>
      {/* Bases and plates. */}
      {[FIRST, SECOND, THIRD].map((b, i) => (
        <mesh key={i} position={[b[0], 0.05, b[1]]} rotation-y={Math.PI / 4} castShadow receiveShadow>
          <boxGeometry args={[0.457, 0.1, 0.457]} />
          <meshStandardMaterial color="#fbfbf8" roughness={0.6} />
        </mesh>
      ))}
      <mesh geometry={plateGeo} rotation-x={Math.PI / 2} position={[0, 0.03, 0]} receiveShadow>
        <meshStandardMaterial color="#fbfbf8" roughness={0.6} />
      </mesh>
      <mesh geometry={plateGeo} rotation={[Math.PI / 2, 0, Math.PI / 2 - ZONES.bullpen.yaw]}
        position={[bp[0], 0.03, bp[1]]}>
        <meshStandardMaterial color="#fbfbf8" roughness={0.6} />
      </mesh>
      {/* Foul poles, painted gold, with a fair-side screen. */}
      {poles.map(([x, z], i) => (
        <group key={i} position={[x * 1.005, 0, z * 1.005]}>
          <mesh position={[0, 16, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.22, 32, 12]} />
            <meshStandardMaterial color={GOLD} metalness={0.3} roughness={0.4} />
          </mesh>
          <mesh position={[-Math.sign(x) * 0.55, 18, 0]} rotation-y={Math.sign(x) * Math.PI / 4}>
            <boxGeometry args={[0.04, 26, 1.0]} />
            <meshStandardMaterial color={GOLD} metalness={0.2} roughness={0.5} transparent opacity={0.85} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
