import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useBallpark } from '../store';
import { Field } from './Field';
import { Facilities } from './Facilities';
import { SkyLight } from './SkyLight';
import { Stadium } from './Stadium';
import { PlayerFigure } from './PlayerFigure';
import { placements, poseSource, type Placement } from './placements';
import { isFootball, SPORT } from './sport';
import * as football from './football/World';
import { playerObjects } from './registry';
import { keepDrawing } from './keepDrawing';
import { Manager } from './Manager';
import { helperBadge } from '../ui/jobView';
import { cards, type BallparkState, type Card } from '@bb/shared';

const PLACEMENT_TICK_MS = 5000;

function Players() {
  const state = useBallpark((s) => s.state);
  const selected = useBallpark((s) => s.selected);
  const select = useBallpark((s) => s.select);
  // Re-place every few seconds so working players rotate drills (DRILL_ROTATION_MS) and jog to the new spot.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), PLACEMENT_TICK_MS);
    return () => clearInterval(id);
  }, []);
  const list = useMemo(() => (state ? placements(state, now) : []), [state, now]);
  // Helper caps across all drills: build each scene once here only to decide which helpers to leave out.
  const hidden = useMemo(() => SPORT.hiddenHelpers(list.map((pl) => {
    const src = poseSource(pl.target, pl.slot);
    return src ? SPORT.makeScene(src, pl.player, pl.slot) : null;
  })).map((h) => h.join(',')), [list]);
  return (
    <group>
      {list.map((pl, i) => (
        <PlayerFigure key={pl.player.id} placement={pl} selected={selected === pl.player.id} onSelect={select}
          hiddenHelpers={hidden[i]} bubble={state ? bubbleFor(state, pl) : undefined}
          helper={state && pl.assignment ? helperBadge(state, pl.assignment)?.text : undefined} />
      ))}
      {state && <HelperLinks state={state} list={list} selected={selected} />}
    </group>
  );
}

const BUBBLE: Record<Card['kind'], string> = { question: `Question, ${SPORT.words.chief}?`, plan: 'Plan OK?', permission: 'May I?',
  result: `All done, ${SPORT.words.chief}!`, broke: '' };

/** What the first in line says; bubbles for the whole line would cover each other. */
function bubbleFor(state: BallparkState, pl: Placement): string | undefined {
  const c = pl.target === 'manager' && pl.slot === 0 ? cards(state).find((x) => x.playerId === pl.player.id) : undefined;
  return c && BUBBLE[c.kind];
}

const LINK_MAX = 16;
const linkMat = new THREE.LineBasicMaterial({ color: '#ffc52f', transparent: true, opacity: 0.45, depthWrite: false,
  toneMapped: false });

/** Faint lines from subagent players to their parent, while either end is selected. */
function HelperLinks({ state, list, selected }: { state: BallparkState; list: Placement[]; selected: string | null }) {
  const pairs = useMemo(() => {
    if (!selected) return [];
    const out: [string, string][] = [];
    for (const pl of list) {
      const parent = pl.assignment ? helperBadge(state, pl.assignment)?.parentId : undefined;
      if (parent && (pl.player.id === selected || parent === selected)) out.push([pl.player.id, parent]);
    }
    return out.slice(0, LINK_MAX);
  }, [state, list, selected]);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINK_MAX * 6), 3));
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(() => {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    for (const [a, b] of pairs) {
      const oa = playerObjects.get(a), ob = playerObjects.get(b);
      if (!oa || !ob) continue;
      pos.setXYZ(n++, oa.position.x, oa.position.y + 1.3, oa.position.z);
      pos.setXYZ(n++, ob.position.x, ob.position.y + 1.3, ob.position.z);
    }
    pos.needsUpdate = true;
    geo.setDrawRange(0, n);
  });
  return <lineSegments geometry={geo} material={linkMat} frustumCulled={false} />;
}

const goalTarget = new THREE.Vector3();
const goalCam = new THREE.Vector3();
const lastPlayer = new THREE.Vector3();
const tmp = new THREE.Vector3();

/** Flies the camera to the selected player, then follows him until the user grabs the controls. */
function CameraRig({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  const selected = useBallpark((s) => s.selected);
  const camera = useThree((s) => s.camera);
  const mode = useRef<'free' | 'fly' | 'follow'>('free');

  useEffect(() => {
    const o = selected ? playerObjects.get(selected) : undefined;
    const c = controls.current;
    if (!o || !c) { mode.current = 'free'; return; }
    goalTarget.copy(o.position).setY(o.position.y + 1.1);
    // Keep the side the user is looking from; if that would park the camera in the stands or behind the net
    // (players in the dugout or by a wall), come in from the open instead.
    tmp.copy(camera.position).sub(c.target).setY(0);
    if (tmp.lengthSq() < 1e-4) tmp.set(0, 0, -1);
    tmp.normalize();
    if (!SPORT.onField(goalTarget.x + tmp.x * 8, goalTarget.z + tmp.z * 8)) {
      tmp.set(SPORT.camera.open[0] - o.position.x, 0, SPORT.camera.open[1] - o.position.z);
      if (tmp.lengthSq() < 4) tmp.set(0, 0, -1);
      tmp.normalize();
    }
    tmp.setY(0.55).normalize();
    goalCam.copy(goalTarget).addScaledVector(tmp, 9);
    lastPlayer.copy(o.position);
    mode.current = 'fly';
    keepDrawing();
    const stop = () => { mode.current = 'free'; };
    c.addEventListener('start', stop);
    return () => c.removeEventListener('start', stop);
  }, [selected, camera, controls]);

  // Dev-only handle, so that screenshot scripts can frame the camera.
  useEffect(() => { if (import.meta.env.DEV) Object.assign(window, { __controls: controls.current }); }, [controls]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    const o = selected ? playerObjects.get(selected) : undefined;
    if (o && mode.current !== 'free') {
      // Follow the player as he moves.
      tmp.copy(o.position).sub(lastPlayer);
      lastPlayer.copy(o.position);
      goalTarget.add(tmp);
      goalCam.add(tmp);
      if (mode.current === 'fly') {
        const k = 1 - Math.exp(-3.5 * Math.min(dt, 0.25));
        c.target.lerp(goalTarget, k);
        camera.position.lerp(goalCam, k);
        if (camera.position.distanceTo(goalCam) < 0.05) mode.current = 'follow';
        keepDrawing();
      } else {
        c.target.add(tmp);
        camera.position.add(tmp);
      }
    }
    if (c.target.y < 0) c.target.y = 0;
  });
  return null;
}

export function Ballpark() {
  const controls = useRef<OrbitControlsImpl>(null);
  return (
    <>
      <SkyLight />
      {isFootball ? <><football.Field /><football.Sideline /><football.Stadium /></> : <><Field /><Facilities /><Stadium /></>}
      <Manager />
      <Players />
      <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} target={SPORT.camera.at}
        minDistance={2.5} maxDistance={420} maxPolarAngle={Math.PI / 2 - 0.06} />
      <CameraRig controls={controls} />
    </>
  );
}
