import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Drill, PlayerStatus, RosterEntry } from '@bb/shared';
import { bpThrowerPose, drillPose, isBattingDrill, penCatcherPose, type PoseKind } from './drillMotion';
import { copyPose, HIT, idlePose, newPose, type Pose } from './pose';
import { newSceneFrame, type PartnerInfo } from './scene';
import { makeScene, sceneFrame, sceneTime } from './drillScenes';
import { DrillScene, type DrillSceneHandle } from './DrillScene';
import { activityLine, statusText } from './drillLabels';
import { anchorFor, facingFor, groundY, hashString, type Placement, type Target } from './layout';
import { figureParts, SKIN_TONES } from './figureParts';
import { applyPose, Rig, useBones } from './Rig';
import { drillOccupants, type Occupant } from './sceneSync';
import { glowTexture, jerseyTexture } from './textures';
import { LOOKS } from './playerBody';
import { playerObjects } from './registry';
import { keepDrawing } from './keepDrawing';
import { useHover } from '../store';

export { applyPose } from './Rig';

export const STATUS_COLOR: Record<PlayerStatus, string> = {
  idle: '#9aa3ad', working: '#36d46b', waiting: '#ff7a1a', testing: '#3d8bff', done: '#FFC52F', error: '#ff3b3b',
};

const NAMEPLATE_RANGE = 25;
const TRAVEL_SPEED = 6.5;
const CATCH_UP_SPEED = 11;
/** Seconds of history drawn as the ball's motion streak. */
const TRAIL_DT = [0.04, 0.08, 0.12];

type StatusMats = Record<PlayerStatus, { ball: THREE.MeshBasicMaterial; glow: THREE.SpriteMaterial }>;
let statusMats: StatusMats | null = null;
function statusMaterials(): StatusMats {
  if (statusMats) return statusMats;
  const tex = glowTexture();
  const out = {} as StatusMats;
  for (const [k, c] of Object.entries(STATUS_COLOR) as [PlayerStatus, string][]) {
    out[k] = {
      ball: new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6), toneMapped: false }),
      glow: new THREE.SpriteMaterial({ map: tex, color: c, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false }),
    };
  }
  return (statusMats = out);
}

let ringMat: THREE.MeshBasicMaterial | null = null;
const selectedRingMaterial = () => (ringMat ??= new THREE.MeshBasicMaterial({
  color: '#FFC52F', transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false }));

function useLetters(name: string, number: number | string) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({
    map: jerseyTexture(name, number), roughness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }), [name, number]);
  useEffect(() => () => { mat.map?.dispose(); mat.dispose(); }, [mat]);
  return mat;
}

interface PlayerProps {
  placement: Placement;
  selected: boolean;
  onSelect(id: string): void;
  /** Comma-separated scene actor indices not to draw (helper caps); a string so the prop compares by value. */
  hiddenHelpers?: string;
  /** Speech bubble over his head (first in line at the manager). */
  bubble?: string;
  /** "Helper of #27 Adames · Explore" for a subagent player. */
  helper?: string;
}

const STANDING: ReadonlySet<Target> = new Set(['dugout', 'manager', 'trainer']);

/**
 * What drives a player's pose: a drill, the cage, or nothing (idle in the dugout, with the manager,
 * in the trainer's room, or in a waiting line).
 */
export function poseSource(target: Target, slot: number): PoseKind | null {
  if (STANDING.has(target)) return null;
  if ((target === 'cage' || target === 'bullpen' || target === 'pitcherFielding') && slot > 0) return null;
  return target as PoseKind;
}

export function PlayerFigure({ placement, selected, onSelect, hiddenHelpers = '', bubble, helper }: PlayerProps) {
  const { player: p, target, slot, status, assignment } = placement;
  const seed = useMemo(() => hashString(p.id), [p.id]);
  const letters = useLetters(p.name, p.number);
  const [bones, bone] = useBones();
  const outer = useRef<THREE.Group>(null);
  const [near, setNear] = useState(false);
  const [hover, setHover] = useState(false);
  const nearRef = useRef(false);

  const anchor = useMemo(() => anchorFor(target, p, slot), [target, p, slot]);
  const facing = useMemo(() => facingFor(target, p, slot), [target, p, slot]);
  const src = poseSource(target, slot);
  const batting = src !== null && isBattingDrill(src);
  const mats = statusMaterials()[status];

  const scene = useMemo(() => (src ? makeScene(src, p, slot) : null), [src, p, slot]);
  const frames = useMemo(() => ({ now: newSceneFrame(), trail: [newSceneFrame(), newSceneFrame(), newSceneFrame()],
    partner: { real: false, throwsLeft: false } as PartnerInfo }), []);
  const sceneView = useRef<DrillSceneHandle>(null);
  const hidden = useMemo(() => (hiddenHelpers ? hiddenHelpers.split(',').map(Number) : []), [hiddenHelpers]);

  // Tell partners and the Facilities staff that someone is working this spot.
  const occ = useRef<Occupant>({ player: p, locked: false });
  useEffect(() => {
    if (!src) return;
    const key = `${target}:${slot}`, o = occ.current;
    o.player = p;
    o.locked = false;
    drillOccupants.set(key, o);
    return () => { if (drillOccupants.get(key) === o) drillOccupants.delete(key); };
  }, [src, target, slot, p]);

  const sim = useRef<{ pos: THREE.Vector3; yaw: number; travelled: number; lock: number; idle: number; pose: Pose } | null>(null);
  if (!sim.current) {
    sim.current = { pos: new THREE.Vector3(anchor[0], anchor[1], anchor[2]), yaw: facing, travelled: 0, lock: 0,
      idle: (seed % 1000) / 97, pose: newPose() };
  }
  // A new spot: jog there before running the drill exactly.
  useEffect(() => { sim.current!.lock = 0; keepDrawing(); }, [target, slot]);

  useEffect(() => {
    const o = outer.current;
    if (!o) return;
    playerObjects.set(p.id, o);
    return () => { if (playerObjects.get(p.id) === o) playerObjects.delete(p.id); };
  }, [p.id]);

  useFrame(({ clock, camera }, dtRaw) => {
    const s = sim.current!, o = outer.current;
    if (!o || !bones.root) return;
    const dt = Math.min(0.1, dtRaw);
    const pose = s.pose;
    let t = 0;
    let partnerReady = true;
    // His own clock, so that he doesn't jump when the page draws again after a pause.
    if (src === null) idlePose(s.idle += dt, seed % 13, pose);
    else if (scene) {
      t = sceneTime(src, slot, clock.elapsedTime, seed);
      const pi = frames.partner;
      if (scene.partnerKey) {
        const mate = drillOccupants.get(scene.partnerKey);
        pi.real = !!mate;
        pi.throwsLeft = mate?.player.throws === 'L';
        partnerReady = !mate || mate.locked;
      }
      sceneFrame(scene, t, frames.now, pi);
      copyPose(frames.now.player, pose);
    } else drillPose(src, clock.elapsedTime + (seed % 1000) / 97, pose);

    // Desired spot = anchor + pose offset rotated into the facing frame.
    const cy = Math.cos(facing), sy = Math.sin(facing);
    const dx = anchor[0] + pose.root[0] * cy + pose.root[2] * sy;
    const dz = anchor[2] - pose.root[0] * sy + pose.root[2] * cy;
    const ex = dx - s.pos.x, ez = dz - s.pos.z;
    const dist = Math.hypot(ex, ez);
    let yawGoal = facing + pose.yaw;
    let travelling = false;
    // Once at his spot he runs the drill exactly (so the ball meets his glove); far off, he jogs over first.
    if (dist > (s.lock > 0 ? 3 : 1.5)) {
      travelling = true;
      s.lock = 0;
      // Close in fast at the end so he can catch a spot that is itself moving (a baserunner's lap).
      const step = Math.min(dist, (dist < 10 ? CATCH_UP_SPEED : TRAVEL_SPEED) * dt);
      s.pos.x += (ex / dist) * step;
      s.pos.z += (ez / dist) * step;
      s.travelled += step;
      yawGoal = Math.atan2(ex, ez);
    } else {
      s.lock = Math.min(1, s.lock + dt);
      const k = 1 - Math.exp(-12 * dt);
      const kk = k + (1 - k) * s.lock;
      s.pos.x += ex * kk;
      s.pos.z += ez * kk;
    }
    s.pos.y = groundY(s.pos.x, s.pos.z) + (travelling ? 0 : pose.root[1]);
    let dy = yawGoal - s.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const ky = 1 - Math.exp(-10 * dt);
    s.yaw += dy * (travelling ? ky : ky + (1 - ky) * s.lock);
    occ.current.locked = s.lock >= 1;
    if (src !== null || s.lock < 1) keepDrawing();

    if (travelling) {
      pose.run = Math.sin((s.travelled / 1.7) * Math.PI * 2);
      pose.crouch = 0.04;
      pose.armSwing = 0;
      pose.glove = 0; pose.spread = 0; pose.lean = 0; pose.kneel = 0; pose.legsOut = 0;
    }
    o.position.copy(s.pos);
    o.rotation.y = s.yaw;
    applyPose(bones, pose, p.throws === 'L', batting, p.bats === 'L', src === 'battingPractice' ? HIT.battingPractice : HIT.cage);

    const view = sceneView.current;
    if (scene && view) {
      const show = s.lock >= 1 && partnerReady;
      if (show && scene.balls > 0) {
        for (let i = 0; i < 3; i++) sceneFrame(scene, t - TRAIL_DT[i]!, frames.trail[i]!, frames.partner);
      }
      view.update(frames.now, frames.trail, show, camera);
    }

    const isNear = camera.position.distanceTo(o.position) < NAMEPLATE_RANGE;
    if (isNear !== nearRef.current) { nearRef.current = isNear; setNear(isNear); }
  });

  const click = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelect(p.id); };
  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    setHover(true);
    useHover.setState({ hover: { id: p.id, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } });
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    useHover.setState({ hover: { id: p.id, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } });
  };
  const out = () => {
    document.body.style.cursor = '';
    setHover(false);
    if (useHover.getState().hover?.id === p.id) useHover.setState({ hover: null });
  };
  useEffect(() => () => { if (useHover.getState().hover?.id === p.id) useHover.setState({ hover: null }); }, [p.id]);

  return (
    <>
      <group ref={outer} onClick={click} onPointerOver={over} onPointerMove={move} onPointerOut={out}>
        <Rig bones={bones} bone={bone} skin={seed % SKIN_TONES.length} look={(seed >>> 4) % LOOKS} letters={letters}
          prop={batting ? 'bat' : 'glove'} gloveLeft={p.throws !== 'L'} />
        <mesh geometry={figureParts().lightBall} material={mats.ball} position={[0, 2.25, 0]} />
        <sprite material={mats.glow} position={[0, 2.25, 0]} scale={[0.75, 0.75, 0.75]} />
        {selected && <mesh geometry={figureParts().ring} material={selectedRingMaterial()} position={[0, 0.03, 0]} />}
        {/* Hovering a far player shows the screen-space tooltip (HoverTip) instead of this in-world plate. */}
        {(near || selected) && !hover && (
          <Html position={[0, 2.55, 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
            <Nameplate p={p} status={status} target={target} helper={helper} activity={statusText(assignment)} />
          </Html>
        )}
        {bubble && (
          <Html position={[0, near || selected ? 3.35 : 2.7, 0]} center zIndexRange={[9, 0]}
            style={{ pointerEvents: 'none' }}>
            <div className="bubble">{bubble}</div>
          </Html>
        )}
      </group>
      {scene && <DrillScene ref={sceneView} ctx={scene} hidden={hidden} />}
    </>
  );
}

/** `activity` is the main status line (statusText): the goal sentence, or what he is doing now. */
export function Nameplate({ p, status, target, activity, helper }: {
  p: RosterEntry; status: PlayerStatus; target: Target; activity: string; helper?: string;
}) {
  return (
    <div className="nameplate">
      <div className="np-top">
        <span className="np-num">{p.number}</span>
        <span className="np-name">{p.name}</span>
        <span className="np-pos">{p.position}</span>
        <i title={status} style={{ width: 8, height: 8, borderRadius: '50%', display: 'inline-block',
          alignSelf: 'center', background: STATUS_COLOR[status] }} />
      </div>
      <div className="np-status" style={{ textTransform: 'none' }}>{activityLine(target, '')}</div>
      {activity && <div className="np-goal">{activity}</div>}
      {helper && <div className="np-helper">{helper}</div>}
    </div>
  );
}

/**
 * A non-roster figure placed by Facilities: the manager in the dugout, the bullpen catcher, the BP thrower at the
 * cage. The BP thrower ("Coach") and the bullpen catcher ("Bullpen") work with whoever is hitting or pitching to
 * them, on the shared clock the cage and bullpen scenes use, so the ball goes from his hand to the hitter or mitt.
 */
export function StaffFigure({ name, number, position, yaw, crouch = 0, skin = 1, look = 0, drill }: {
  name: string; number: string; position: [number, number, number]; yaw: number; crouch?: number; skin?: number; look?: number;
  drill?: Drill;
}) {
  const letters = useLetters(name, number);
  const [bones, bone] = useBones();
  const pose = useMemo(() => newPose(), []);
  const role = name === 'Coach' && drill ? 'bp' : name === 'Bullpen' ? 'pen' : 'other';
  const idle = useRef(0);
  useFrame(({ clock }, dt) => {
    if (!bones.root) return;
    const t = clock.elapsedTime;
    if (role === 'bp' && drillOccupants.get('cage:0')?.locked) {
      bpThrowerPose(t, pose);
      pose.root[0] = pose.root[1] = pose.root[2] = 0;
    } else if (role === 'pen' && drillOccupants.get('bullpen:0')?.locked) {
      penCatcherPose(t, pose);
    } else {
      idlePose(idle.current += Math.min(0.1, dt), 5, pose);
      pose.crouch = Math.max(pose.crouch, crouch);
    }
    applyPose(bones, pose, false, false, false);
  });
  return (
    <group position={position} rotation-y={yaw}>
      <Rig bones={bones} bone={bone} skin={skin} look={look} letters={letters} prop={crouch > 0.5 || drill ? 'glove' : 'none'} gloveLeft />
    </group>
  );
}
