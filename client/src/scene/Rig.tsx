// The articulated figure shared by roster players and the helper figures (partners, coaches, receivers).
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { newRigAngles, rigAngles, type Pose } from './drillMotion';
import { figureParts, SHOULDER_X, SHOULDER_Y, UPPER_ARM } from './figureParts';

export interface Bones {
  root: THREE.Group; hips: THREE.Group; torso: THREE.Group;
  thighL: THREE.Group; thighR: THREE.Group; kneeL: THREE.Group; kneeR: THREE.Group;
  shL: THREE.Group; shR: THREE.Group; elL: THREE.Group; elR: THREE.Group; batPivot: THREE.Group;
}

const BAT_LOADED = new THREE.Vector3(-0.35, 0.8, -0.45).normalize();
const BAT_CONTACT = new THREE.Vector3(0.95, 0.02, 0.35).normalize();
const BAT_FOLLOW = new THREE.Vector3(0.55, 0.4, -0.75).normalize();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const tmpV = new THREE.Vector3();
const angles = newRigAngles();

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Drive the rig from a pose. throwsLeft swaps which arm throws; batsLeft mirrors the swing.
 * batting: armSwing is swing progress (0 loaded .. 1 follow-through). Angles come from drillMotion.rigAngles, the
 * same chain handPoint() uses, so a scripted ball lands in the hand the figure actually shows.
 */
export function applyPose(b: Bones, p: Pose, throwsLeft: boolean, batting: boolean, batsLeft: boolean) {
  const a = rigAngles(p, throwsLeft, angles);
  b.hips.position.y = a.hipsY;
  b.thighL.rotation.set(a.thighLx, 0, a.thighLz);
  b.thighR.rotation.set(a.thighRx, 0, a.thighRz);
  b.kneeL.rotation.x = a.kneeL;
  b.kneeR.rotation.x = a.kneeR;
  b.torso.rotation.set(a.torsoX, 0, 0);

  if (batting) {
    const h = batsLeft ? -1 : 1;
    const s = clamp01(p.armSwing);
    b.torso.rotation.y = h * (-0.55 + 1.9 * s);
    b.shL.rotation.set(-1.05, 0, -0.5);
    b.shR.rotation.set(-1.05, 0, 0.5);
    b.elL.rotation.x = -1.0;
    b.elR.rotation.x = -1.0;
    // Bat direction in the torso frame: loaded over the back shoulder, through the zone, wrapped around.
    if (s < 0.5) tmpV.copy(BAT_LOADED).lerp(BAT_CONTACT, s * 2);
    else tmpV.copy(BAT_CONTACT).lerp(BAT_FOLLOW, (s - 0.5) * 2);
    tmpV.x *= h;
    b.batPivot.quaternion.setFromUnitVectors(Y_AXIS, tmpV.normalize());
    return;
  }

  // Throwing arm T, glove arm G. Left arm sits at +x.
  const shT = throwsLeft ? b.shL : b.shR, shG = throwsLeft ? b.shR : b.shL;
  const elT = throwsLeft ? b.elL : b.elR, elG = throwsLeft ? b.elR : b.elL;
  shT.rotation.set(a.shTx, 0, a.shTz);
  elT.rotation.x = a.elT;
  shG.rotation.set(a.shGx, 0, a.shGz);
  elG.rotation.x = a.elG;
  b.torso.rotation.y = a.torsoY;
}

export function useBones(): [Bones, (k: keyof Bones) => (o: THREE.Group | null) => void] {
  const bones = useRef({} as Bones).current;
  const setters = useMemo(() => {
    const m = new Map<string, (o: THREE.Group | null) => void>();
    return (k: keyof Bones) => {
      let f = m.get(k);
      if (!f) { f = (o) => { if (o) bones[k] = o; }; m.set(k, f); }
      return f;
    };
  }, [bones]);
  return [bones, setters];
}

export type RigProp = 'glove' | 'bat' | 'fungo' | 'none';

interface RigProps {
  skin: number;
  /** Name/number lettering; null for a plain practice pullover. */
  letters: THREE.Material | null;
  prop: RigProp;
  gloveLeft: boolean;
  bone: (k: keyof Bones) => (o: THREE.Group | null) => void;
  shadows?: boolean;
  children?: React.ReactNode;
}

/** The articulated figure. Pose it with applyPose. */
export function Rig({ skin, letters, prop, gloveLeft, bone, shadows = true, children }: RigProps) {
  const P = figureParts();
  const m = P.material;
  const head = P.heads[skin % P.heads.length]!;
  const fore = P.forearms[skin % P.forearms.length]!;
  const leg = (side: 1 | -1, t: keyof Bones, k: keyof Bones) => (
    <group ref={bone(t)} position={[side * 0.105, 0, 0]}>
      <mesh geometry={P.thigh} material={m} castShadow={shadows} />
      <group ref={bone(k)} position={[0, -0.45, 0]}>
        <mesh geometry={P.shin} material={m} castShadow={shadows} />
      </group>
    </group>
  );
  const arm = (side: 1 | -1, s: keyof Bones, e: keyof Bones) => {
    const hasGlove = prop === 'glove' && (side === 1) === gloveLeft;
    return (
      <group ref={bone(s)} position={[side * SHOULDER_X, SHOULDER_Y, 0]}>
        <mesh geometry={P.upperArm} material={m} castShadow={shadows} />
        <group ref={bone(e)} position={[0, -UPPER_ARM, 0]}>
          <mesh geometry={fore} material={m} castShadow={shadows} />
          {hasGlove && <mesh geometry={P.glove} material={m} castShadow={shadows} />}
        </group>
      </group>
    );
  };
  return (
    <group ref={bone('root')}>
      <group ref={bone('hips')} position={[0, 0.97, 0]}>
        {leg(1, 'thighL', 'kneeL')}
        {leg(-1, 'thighR', 'kneeR')}
        <group ref={bone('torso')}>
          <mesh geometry={P.torso} material={m} castShadow={shadows} />
          {letters && <mesh geometry={P.letters} material={letters} />}
          <mesh geometry={head} material={m} position={[0, 0.56, 0]} castShadow={shadows} />
          {arm(1, 'shL', 'elL')}
          {arm(-1, 'shR', 'elR')}
          <group ref={bone('batPivot')} position={[0, 0.3, 0.3]}>
            {prop === 'bat' && <mesh geometry={P.bat} material={m} position={[0, -0.12, 0]} castShadow={shadows} />}
            {/* Fungo: longer and thinner than a game bat. */}
            {prop === 'fungo' && (
              <mesh geometry={P.bat} material={m} position={[0, -0.14, 0]} scale={[0.75, 1.2, 0.75]}
                castShadow={shadows} />
            )}
          </group>
        </group>
      </group>
      {children}
    </group>
  );
}
