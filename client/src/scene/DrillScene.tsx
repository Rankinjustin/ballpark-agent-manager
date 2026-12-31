// Renders a drill scene (balls, helper figures, the stretch band) from a SceneFrame. PlayerFigure computes the frame
// in its own useFrame and pushes it here with update(), so the ball, the player and his partner always agree.
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { HIT } from './pose';
import type { ActorSpec, Scene, SceneActor, SceneFrame } from './scene';
import { applyPose, Rig, useBones } from './Rig';
import { GearView } from './football/Gear';
import { SPORT } from './sport';

export interface DrillSceneHandle {
  /** frame = now; trail = the same scene a few hundredths of a second earlier (motion streak). */
  update(frame: SceneFrame, trail: readonly SceneFrame[], visible: boolean, camera: THREE.Camera): void;
}

interface Shared {
  ball: THREE.BufferGeometry; ballMat: THREE.Material;
  trailMats: THREE.MeshBasicMaterial[];
  shadow: THREE.CircleGeometry; shadowMat: THREE.MeshBasicMaterial;
  band: THREE.CylinderGeometry; bandMat: THREE.MeshStandardMaterial;
}
let shared: Shared | null = null;
function sharedAssets(): Shared {
  return (shared ??= {
    ball: SPORT.ball.shape(),
    ballMat: SPORT.ball.paint(),
    trailMats: [0.5, 0.3, 0.15].map((o) => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true,
      opacity: o, depthWrite: false, toneMapped: false })),
    shadow: new THREE.CircleGeometry(SPORT.ball.r * 1.2, 14).rotateX(-Math.PI / 2),
    shadowMat: new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.32, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4 }),
    band: new THREE.CylinderGeometry(0.014, 0.014, 1, 6),
    bandMat: new THREE.MeshStandardMaterial({ color: '#2fb35a', roughness: 0.6 }),
  });
}

const TRAIL_SCALE = [0.85, 0.7, 0.55];

const w = new THREE.Vector3();
const dir = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const scratch = [0, 0, 0];

interface HelperHandle { update(a: SceneActor, visible: boolean): void }

const SKIN: Record<ActorSpec['role'], number> = { partner: 1, coach: 3, receiver: 2, pivot: 4 };
const LOOK: Record<ActorSpec['role'], number> = { partner: 0, coach: 2, receiver: 1, pivot: 0 };

/** A practice partner, coach, receiver or pivot man: plain clothes, no name or number. */
const HelperFigure = forwardRef<HelperHandle, { spec: ActorSpec }>(function HelperFigure({ spec }, ref) {
  const [bones, bone] = useBones();
  const group = useRef<THREE.Group>(null);
  useImperativeHandle(ref, () => ({
    update(a, visible) {
      const g = group.current;
      if (!g || !bones.root) return;
      g.visible = visible && a.on;
      if (!g.visible) return;
      g.position.set(a.p[0], a.p[1], a.p[2]);
      g.rotation.y = a.yaw;
      applyPose(bones, a.pose, spec.throwsLeft, a.batting, false, HIT.fungo);
    },
  }), [bones, spec]);
  return (
    <group ref={group} visible={false}>
      <Rig bones={bones} bone={bone} skin={SKIN[spec.role]} look={LOOK[spec.role]} letters={null} prop={spec.prop}
        gloveLeft={!spec.throwsLeft} coach={spec.role === 'coach' && !!SPORT.figure.jacket} />
    </group>
  );
});

const NONE: readonly number[] = [];

/** `hidden`: actor indices not drawn (helper caps); their balls still play. */
export const DrillScene = forwardRef<DrillSceneHandle, { ctx: Scene; hidden?: readonly number[] }>(
  function DrillScene({ ctx, hidden = NONE }, ref) {
    const S = sharedAssets();
    const balls = useRef<(THREE.Mesh | null)[]>([]);
    const trails = useRef<(THREE.Mesh | null)[]>([]);
    const shadows = useRef<(THREE.Mesh | null)[]>([]);
    const helpers = useRef<(HelperHandle | null)[]>([]);
    const band = useRef<THREE.Mesh>(null);
    const tilts = useRef<THREE.Group>(null);
    const ballIdx = useMemo(() => Array.from({ length: ctx.balls }, (_, i) => i), [ctx.balls]);

    useImperativeHandle(ref, () => ({
      update(frame, trail, visible, camera) {
        for (let i = 0; i < ctx.balls; i++) {
          const m = balls.current[i], sh = shadows.current[i];
          if (!m || !sh) continue;
          const b = frame.balls[i]!;
          const on = visible && b.on;
          m.visible = on;
          sh.visible = on;
          if (!on) {
            for (let k = 0; k < 3; k++) { const tm = trails.current[i * 3 + k]; if (tm) tm.visible = false; }
            continue;
          }
          m.position.set(b.p[0], b.p[1], b.p[2]);
          ctx.toWorld(b.p, scratch);
          w.set(scratch[0]!, scratch[1]!, scratch[2]!);
          const s = Math.max(1, camera.position.distanceTo(w) / SPORT.ball.near);
          m.scale.setScalar(s);
          if (b.axis !== undefined) {
            const from = trail[0]?.balls[i];
            if (b.axis) dir.set(...b.axis);
            else if (from?.on) dir.set(b.p[0] - from.p[0], b.p[1] - from.p[1], b.p[2] - from.p[2]);
            else dir.set(0, 0, 0);
            // One that hardly moves, under an arm, points ahead.
            if (dir.length() < 0.03) dir.set(0, 0, 1);
            m.quaternion.setFromUnitVectors(Y, dir.normalize());
          }
          // Shadow on the ground under the ball tells its height at a glance (fly balls especially).
          const gy = SPORT.groundY(scratch[0]!, scratch[2]!) - ctx.anchor[1];
          sh.position.set(b.p[0], gy + 0.012, b.p[2]);
          sh.scale.setScalar(s * Math.max(0.5, 1.4 - (b.p[1] - gy) * 0.04));
          // Motion streak: earlier positions, only while the ball is really moving.
          let prev = b.p;
          for (let k = 0; k < 3; k++) {
            const tm = trails.current[i * 3 + k];
            if (!tm) continue;
            const tb = trail[k]?.balls[i];
            const d = tb ? Math.hypot(tb.p[0] - prev[0], tb.p[1] - prev[1], tb.p[2] - prev[2]) : 0;
            tm.visible = !!tb && tb.on && d > 0.08 && d < 3;
            if (tm.visible && tb) {
              tm.position.set(tb.p[0], tb.p[1], tb.p[2]);
              tm.scale.setScalar(s * TRAIL_SCALE[k]!);
              tm.quaternion.copy(m.quaternion);
              prev = tb.p;
            }
          }
        }
        if (tilts.current) tilts.current.rotation.x = visible ? frame.tilt : 0;
        for (let i = 0; i < ctx.actors.length; i++) helpers.current[i]?.update(frame.actors[i]!, visible);
        const bm = band.current;
        if (bm) {
          bm.visible = visible && frame.band.on;
          if (bm.visible) {
            const a = frame.band.a, b = frame.band.b;
            dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
            const len = dir.length();
            bm.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
            bm.quaternion.setFromUnitVectors(Y, dir.multiplyScalar(1 / Math.max(len, 1e-4)));
            bm.scale.set(1, len, 1);
          }
        }
      },
    }), [ctx]);

    return (
      <group position={ctx.anchor} rotation-y={ctx.facing}>
        {ballIdx.map((i) => (
          <group key={i}>
            <mesh ref={(o) => { balls.current[i] = o; }} geometry={S.ball} material={S.ballMat} visible={false} />
            {[0, 1, 2].map((k) => (
              <mesh key={k} ref={(o) => { trails.current[i * 3 + k] = o; }} geometry={S.ball} material={S.trailMats[k]}
                visible={false} />
            ))}
            <mesh ref={(o) => { shadows.current[i] = o; }} geometry={S.shadow} material={S.shadowMat}
              visible={false} />
          </group>
        ))}
        {ctx.actors.map((spec, i) => (hidden.includes(i) ? null
          : <HelperFigure key={i} spec={spec} ref={(h) => { helpers.current[i] = h; }} />))}
        {ctx.gear?.map((g, i) => <GearView key={i} gear={g} tilts={tilts} />)}
        {ctx.kind === 'pitcherStretch' && <mesh ref={band} geometry={S.band} material={S.bandMat} visible={false} />}
      </group>
    );
  },
);
