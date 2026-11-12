// Fan-shaped retractable roof: seven wedge panels that pivot about a point high behind home plate and ride a
// semicircular track on the outfield window wall. The two outer panels are fixed over the foul-line stands; the
// five movable panels stack on top of them when the roof is open (the default; `?roof=closed` shows it shut).
// Each panel carries exposed crescent-shaped steel lattice trusses on top.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Pivot (x, z) behind home plate and its height. */
export const PIVOT: [number, number] = [0, -55];
export const PIVOT_Y = 60;
/** Track radius about the pivot and its height (about 150 ft) above the outfield window wall. */
export const R_OUT = 218;
export const TRACK_Y = 46;
const R_IN = 6;
/** Panel half-angle: about 140 ft wide at the outfield end. */
export const PANEL_HALF = THREE.MathUtils.degToRad(6.5);
const ARCH = 14; // rise of the skin above the straight pivot-to-track line
const LEVEL = 2.6; // vertical step between nested panels
export const STEEL = '#6f9583'; // the park's green roof steel

export function skinY(r: number): number {
  const t = (r - R_IN) / (R_OUT - R_IN);
  return THREE.MathUtils.lerp(PIVOT_Y, TRACK_Y, t) + ARCH * Math.sin(Math.PI * t);
}

function trussDepth(r: number): number {
  const t = (r - R_IN) / (R_OUT - R_IN);
  return 2.5 + 15 * Math.sin(Math.PI * t);
}

const SPAN = 2 * PANEL_HALF; // centre spacing when closed (panels just overlap)
/** Panel layout: [closed angle, open angle, nesting level]. Angles about the pivot, + toward left field. */
const PANELS: [number, number, number][] = [
  [3 * SPAN, 3 * SPAN, 0], [-3 * SPAN, -3 * SPAN, 0], // fixed
  [2 * SPAN, 3 * SPAN, 1], [-2 * SPAN, -3 * SPAN, 1],
  [SPAN, 3 * SPAN, 2], [-SPAN, -3 * SPAN, 2],
  [0, 3 * SPAN, 3],
];

function panelGeometry(): THREE.BufferGeometry {
  const nr = 40, na = 8;
  const p: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nr; i++) {
    const r = R_IN + ((R_OUT - R_IN) * i) / nr;
    for (let j = 0; j <= na; j++) {
      const a = -PANEL_HALF + (2 * PANEL_HALF * j) / na;
      p.push(r * Math.sin(a), skinY(r), r * Math.cos(a));
    }
  }
  for (let i = 0; i < nr; i++) {
    for (let j = 0; j < na; j++) {
      const a = i * (na + 1) + j, b = a + 1, c = a + na + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _d = new THREE.Vector3();

/** A square-section beam from a to b, as a box. */
function beam(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.BufferGeometry {
  _d.subVectors(b, a);
  const len = _d.length();
  const g = new THREE.BoxGeometry(t, t, len);
  g.deleteAttribute('uv');
  _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _d.normalize());
  _m.compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), _q, new THREE.Vector3(1, 1, 1));
  return g.applyMatrix4(_m);
}

/** Two crescent lattice trusses over the panel, tied together, plus edge and cross ribs on the skin. */
function trussGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const n = 26;
  const at = (r: number, a: number, y: number) => new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));
  const tops: THREE.Vector3[][] = [];
  for (const a of [-0.55 * PANEL_HALF, 0.55 * PANEL_HALF]) {
    const bot: THREE.Vector3[] = [], top: THREE.Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const r = R_IN + 4 + ((R_OUT - R_IN - 4) * i) / n;
      bot.push(at(r, a, skinY(r) + 0.4));
      top.push(at(r, a, skinY(r) + trussDepth(r)));
    }
    for (let i = 0; i < n; i++) {
      parts.push(beam(bot[i]!, bot[i + 1]!, 1.0), beam(top[i]!, top[i + 1]!, 1.3));
      parts.push(beam(i % 2 ? bot[i]! : top[i]!, i % 2 ? top[i + 1]! : bot[i + 1]!, 0.45));
    }
    for (let i = 0; i <= n; i++) parts.push(beam(bot[i]!, top[i]!, 0.5));
    tops.push(top);
  }
  for (let i = 1; i < n; i += 2) parts.push(beam(tops[0]![i]!, tops[1]![i]!, 0.5));
  // Edge ribs along both sides of the skin and cross ribs across it.
  for (const a of [-PANEL_HALF, PANEL_HALF]) {
    for (let i = 0; i < n; i++) {
      const r0 = R_IN + ((R_OUT - R_IN) * i) / n, r1 = R_IN + ((R_OUT - R_IN) * (i + 1)) / n;
      parts.push(beam(at(r0, a, skinY(r0) - 0.3), at(r1, a, skinY(r1) - 0.3), 0.8));
    }
  }
  for (let i = 1; i < n; i += 2) {
    const r = R_IN + ((R_OUT - R_IN) * i) / n;
    parts.push(beam(at(r, -PANEL_HALF, skinY(r) - 0.3), at(r, PANEL_HALF, skinY(r) - 0.3), 0.5));
  }
  return mergeGeometries(parts)!;
}

function roofIsOpen(): boolean {
  if (typeof window === 'undefined') return true;
  return new URLSearchParams(window.location.search).get('roof') !== 'closed';
}

function PanelSet() {
  const skinRef = useRef<THREE.InstancedMesh>(null);
  const trussRef = useRef<THREE.InstancedMesh>(null);
  const { skin, truss, skinMat, steelMat } = useMemo(() => ({
    skin: panelGeometry(),
    truss: trussGeometry(),
    skinMat: new THREE.MeshStandardMaterial({ color: '#d4d8d6', metalness: 0.35, roughness: 0.5,
      side: THREE.DoubleSide }),
    steelMat: new THREE.MeshStandardMaterial({ color: STEEL, metalness: 0.45, roughness: 0.45 }),
  }), []);
  useLayoutEffect(() => {
    const open = roofIsOpen();
    const o = new THREE.Object3D();
    PANELS.forEach(([closed, opened, level], i) => {
      o.rotation.set(0, open ? opened : closed, 0);
      o.position.set(0, level * LEVEL, 0);
      o.updateMatrix();
      skinRef.current?.setMatrixAt(i, o.matrix);
      trussRef.current?.setMatrixAt(i, o.matrix);
    });
    for (const m of [skinRef.current, trussRef.current]) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, []);
  return (
    <>
      <instancedMesh ref={skinRef} args={[skin, skinMat, PANELS.length]} castShadow receiveShadow />
      <instancedMesh ref={trussRef} args={[truss, steelMat, PANELS.length]} castShadow />
    </>
  );
}

/** Outfield track beam, its end towers, and the A-frame of green beams holding the pivot. */
function Supports() {
  const { geo, mat } = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    const A = 3 * SPAN + PANEL_HALF + 0.05;
    const n = 64;
    const arc = (a: number, y: number) => new THREE.Vector3(R_OUT * Math.sin(a), y, R_OUT * Math.cos(a));
    for (let i = 0; i < n; i++) {
      const a0 = -A + (2 * A * i) / n, a1 = -A + (2 * A * (i + 1)) / n;
      parts.push(beam(arc(a0, TRACK_Y - 1.5), arc(a1, TRACK_Y - 1.5), 3.2));
    }
    // Tapered towers under the track ends, beyond the window wall.
    for (const s of [-1, 1]) {
      const g = new THREE.CylinderGeometry(2.6, 5, TRACK_Y, 4);
      g.deleteAttribute('uv');
      const p = arc(s * A, TRACK_Y / 2);
      parts.push(g.rotateY(Math.PI / 4).translate(p.x, p.y - 1.5, p.z));
    }
    // Pivot: a ring beam on two leaning legs that rise from behind the home-plate stands, braced together.
    const hub = new THREE.Vector3(0, PIVOT_Y, 0);
    for (const s of [-1, 1]) parts.push(beam(new THREE.Vector3(s * 22, 0, -32), hub, 3.4));
    parts.push(beam(new THREE.Vector3(-11, PIVOT_Y / 2, -16), new THREE.Vector3(11, PIVOT_Y / 2, -16), 2.2));
    const ring = new THREE.CylinderGeometry(5, 5, 2.4, 20);
    ring.deleteAttribute('uv');
    parts.push(ring.translate(0, PIVOT_Y + 0.4, 0));
    return {
      geo: mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!,
      mat: new THREE.MeshStandardMaterial({ color: STEEL, metalness: 0.4, roughness: 0.5 }),
    };
  }, []);
  return <mesh geometry={geo} material={mat} castShadow receiveShadow />;
}

export function Roof() {
  return (
    <group position={[PIVOT[0], 0, PIVOT[1]]}>
      <PanelSet />
      <Supports />
    </group>
  );
}
