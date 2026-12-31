// The articulated figure shared by roster players and the helper figures (partners, coaches, receivers).
import { useEffect, useMemo, useRef, useState } from 'react';
import { invalidate } from '@react-three/fiber';
import * as THREE from 'three';
import { HIT, newRigAngles, RIG, rigAngles, type Pose } from './pose';
import { figureParts, SKIN_TONES } from './figureParts';
import { COACH, loadBody, LOOKS, wear, type Hold } from './playerBody';

export interface Bones {
  root: THREE.Group; hips: THREE.Group; torso: THREE.Group;
  thighL: THREE.Group; thighR: THREE.Group; kneeL: THREE.Group; kneeR: THREE.Group; footL: THREE.Group; footR: THREE.Group;
  shL: THREE.Group; shR: THREE.Group; elL: THREE.Group; elR: THREE.Group; batPivot: THREE.Group;
  /** How the closed hands hold a handle; there once the body is loaded. */
  hold?: { L: Hold; R: Hold };
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/**
 * A right-handed swing: where the hands are and where the bat points, in the torso's frame. The third step, contact, points at the ball
 * instead (HIT).
 */
const SWING = [
  { at: 0, hands: v3(-0.17, 0.4, 0.23), bat: v3(-0.3, 0.85, -0.4) }, // loaded over the back shoulder
  { at: 0.3, hands: v3(-0.06, 0.28, 0.33), bat: v3(-0.85, -0.05, 0.3) }, // the bat lags behind the hands
  { at: 0.5, hands: v3(0.05, 0.22, 0.38), bat: v3(0, 0, 1) },
  { at: 0.7, hands: v3(0.14, 0.32, 0.38), bat: v3(0.95, 0.1, 0.2) },
  { at: 1, hands: v3(0.17, 0.5, 0.22), bat: v3(0.35, 0.45, -0.8) }, // wrapped around
];
const CONTACT = SWING[2]!;
/** The turn of the torso during a swing. */
const turn = (s: number) => -0.55 + 1.9 * s;

const Y_AXIS = new THREE.Vector3(0, 1, 0), X_AXIS = new THREE.Vector3(1, 0, 0);
// Scratch values, so that a picture makes no garbage.
const hands = v3(0, 0, 0), bat = v3(0, 0, 0), ball = v3(0, 0, 0), way = v3(0, 0, 0), out = v3(0, 0, 0);
const hinge = v3(0, 0, 0), z = v3(0, 0, 0), aim = v3(0, 0, 0), side = v3(0, 0, 0), grip = v3(0, 0, 0);
const basis = new THREE.Matrix4(), low = new THREE.Quaternion(), roll = new THREE.Quaternion(), tilt = new THREE.Euler();
const angles = newRigAngles();

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Bends an arm so that its closed hand holds the bat at `to`, with the bat along `bat` (both in the torso's frame). */
function reach(sh: THREE.Group, el: THREE.Group, to: THREE.Vector3, hold: Hold) {
  const { upperArm: a } = RIG, b = -hold.c.y;
  let twist = 0;
  side.set(0, 0, 0);
  // The handle isn't in the middle of the arm. Where it is depends on how the arm lies, so: try, correct, again.
  for (let i = 0; i < 3; i++) {
    way.copy(to).sub(side).sub(sh.position);
    const d = clamp(way.length(), Math.abs(a - b) + 0.01, a + b - 0.005);
    way.normalize();
    // The elbow points down and out.
    out.set(Math.sign(sh.position.x) * 0.6, -0.8, -0.15);
    out.addScaledVector(way, -out.dot(way)).normalize();
    hinge.crossVectors(way, out).normalize();
    const y = out.copy(way).applyAxisAngle(hinge, Math.acos((a * a + d * d - b * b) / (2 * a * d))).negate();
    sh.quaternion.setFromRotationMatrix(basis.makeBasis(hinge, y, z.crossVectors(hinge, y)));
    low.setFromAxisAngle(X_AXIS, Math.acos((a * a + b * b - d * d) / (2 * a * b)) - Math.PI);
    // Turn the forearm until the bat lies in the hand.
    aim.copy(bat).applyQuaternion(roll.copy(sh.quaternion).multiply(low).invert());
    const r = Math.atan2(aim.x, aim.z) - Math.atan2(hold.to.x, hold.to.z);
    // An arm can't turn all the way: around contact the wrists roll over to the other side. Once per picture, not once per try.
    twist = r - 2 * Math.PI * Math.round((r - twist) / (2 * Math.PI));
    el.quaternion.copy(low).multiply(roll.setFromAxisAngle(Y_AXIS, clamp(twist, -1.7, 1.7)));
    side.set(hold.c.x, 0, hold.c.z).applyQuaternion(el.quaternion).applyQuaternion(sh.quaternion);
  }
}

/**
 * Drive the rig from a pose. throwsLeft swaps which arm throws; batsLeft mirrors the swing.
 * batting: armSwing is swing progress (0 loaded .. 1 follow-through), and `hit` is where the bat meets the ball. Angles come from
 * drillMotion.rigAngles, the same chain handPoint() uses, so a scripted ball lands in the hand the figure actually shows.
 */
export function applyPose(b: Bones, p: Pose, throwsLeft: boolean, batting: boolean, batsLeft: boolean,
  hit: readonly [number, number, number] = HIT.cage) {
  const a = rigAngles(p, throwsLeft, angles);
  b.hips.position.y = a.hipsY;
  b.thighL.rotation.set(a.thighLx, 0, a.thighLz);
  b.thighR.rotation.set(a.thighRx, 0, a.thighRz);
  b.kneeL.rotation.x = a.kneeL;
  b.kneeR.rotation.x = a.kneeR;
  // A foot on the ground stays flat; one in the air, or under someone kneeling, follows the shin.
  const flat = (1 - p.kneel) * (1 - p.legsOut);
  b.footL.rotation.x = -clamp(a.thighLx + a.kneeL, -0.5, 0.6) * flat * (1 - 0.7 * Math.max(0, -p.run));
  b.footR.rotation.x = -clamp(a.thighRx + a.kneeR, -0.5, 0.6) * flat * (1 - 0.7 * Math.max(0, p.run));
  b.torso.rotation.set(a.torsoX, 0, 0);

  if (batting) {
    const h = batsLeft ? -1 : 1, s = clamp(p.armSwing, 0, 1);
    b.torso.rotation.y = h * turn(s);
    // The ball as the torso sees it at contact, for a right-hander.
    ball.set(hit[0], hit[1] - a.hipsY, hit[2]).applyEuler(tilt.set(-a.torsoX, 0, 0)).applyAxisAngle(Y_AXIS, -turn(0.5));
    CONTACT.bat.copy(ball).sub(CONTACT.hands).normalize();
    const i = Math.max(1, SWING.findIndex((k) => k.at >= s)), from = SWING[i - 1]!, to = SWING[i]!, k = (s - from.at) / (to.at - from.at);
    hands.lerpVectors(from.hands, to.hands, k);
    bat.lerpVectors(from.bat, to.bat, k).normalize();
    hands.x *= h;
    bat.x *= h;
    b.batPivot.position.copy(hands);
    b.batPivot.quaternion.setFromUnitVectors(Y_AXIS, bat);
    if (b.hold) {
      // The hand nearer the pitcher is at the knob.
      reach(b.shL, b.elL, grip.copy(hands).addScaledVector(bat, 0.045 * -h), b.hold.L);
      reach(b.shR, b.elR, grip.copy(hands).addScaledVector(bat, 0.045 * h), b.hold.R);
    }
    return;
  }

  // Throwing arm T, glove arm G. Left arm sits at +x.
  const shT = throwsLeft ? b.shL : b.shR, shG = throwsLeft ? b.shR : b.shL;
  const elT = throwsLeft ? b.elL : b.elR, elG = throwsLeft ? b.elR : b.elL;
  shT.rotation.set(a.shTx, 0, a.shTz);
  elT.rotation.set(a.elT, 0, a.elTz);
  shG.rotation.set(a.shGx, 0, a.shGz);
  elG.rotation.set(a.elG, 0, a.elGz);
  b.torso.rotation.y = a.torsoY;
}

export function useBones(): [Bones, (k: Joint) => (o: THREE.Group | null) => void] {
  const bones = useRef({} as Bones).current;
  const setters = useMemo(() => {
    const m = new Map<string, (o: THREE.Group | null) => void>();
    return (k: Joint) => {
      let f = m.get(k);
      if (!f) { f = (o) => { if (o) bones[k] = o; }; m.set(k, f); }
      return f;
    };
  }, [bones]);
  return [bones, setters];
}

type Joint = Exclude<keyof Bones, 'hold'>;
export type RigProp = 'glove' | 'bat' | 'fungo' | 'none';

interface RigProps {
  bones: Bones;
  bone: (k: Joint) => (o: THREE.Group | null) => void;
  skin: number;
  /** Which face and build, 0 .. LOOKS - 1. */
  look: number;
  /** Name/number lettering; null for a plain practice pullover. */
  letters: THREE.Material | null;
  prop: RigProp;
  gloveLeft: boolean;
  /** In a coach's cap and jacket, whatever his look. Only in football. */
  coach?: boolean;
}

/** The articulated figure. Pose it with applyPose. */
export function Rig({ bones, bone, skin, look, letters, prop, gloveLeft, coach = false }: RigProps) {
  const P = figureParts();
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let off = () => {}, gone = false;
    loadBody(coach ? 'coach' : 'player').then((body) => {
      if (gone) return;
      off = wear(bones, body, { look: coach ? COACH.look : look % LOOKS, tone: skin % SKIN_TONES.length, gloved: prop !== 'glove' ? null : gloveLeft ? 'L' : 'R',
        bat: prop === 'bat' || prop === 'fungo', letters });
      invalidate();
    }, () => { if (!gone) setBroken(true); });
    return () => { gone = true; off(); };
  }, [bones, skin, look, letters, prop, gloveLeft, coach]);
  const leg = (s: 1 | -1, thigh: Joint, knee: Joint, foot: Joint) => (
    <group ref={bone(thigh)} position={[s * RIG.hipX, 0, 0]}>
      <group ref={bone(knee)} position={[0, -RIG.thigh, 0]}>
        <group ref={bone(foot)} position={[0, -RIG.ankle, 0]} />
      </group>
    </group>
  );
  const arm = (s: 1 | -1, shoulder: Joint, elbow: Joint) => (
    <group ref={bone(shoulder)} position={[s * RIG.shoulderX, RIG.shoulderY, 0]}>
      <group ref={bone(elbow)} position={[0, -RIG.upperArm, 0]} />
    </group>
  );
  return (
    <>
      <mesh geometry={P.spot} material={P.spotMaterial} position-y={0.025} />
      {/* What clicks hit. It is only drawn when the body can't be loaded. */}
      <mesh geometry={P.simple} material={P.simpleMaterial} position-y={0.92} visible={broken} />
      <group ref={bone('root')}>
        <group ref={bone('hips')} position={[0, 0.97, 0]}>
          {leg(1, 'thighL', 'kneeL', 'footL')}
          {leg(-1, 'thighR', 'kneeR', 'footR')}
          <group ref={bone('torso')}>
            {arm(1, 'shL', 'elL')}
            {arm(-1, 'shR', 'elR')}
            <group ref={bone('batPivot')} position={[0, 0.3, 0.3]}>
              {prop === 'bat' && <mesh geometry={P.bat} material={P.material} position={[0, -0.12, 0]} />}
              {/* Fungo: longer and thinner than a game bat. */}
              {prop === 'fungo' && <mesh geometry={P.bat} material={P.material} position={[0, -0.14, 0]} scale={[0.75, 1.2, 0.75]} />}
            </group>
          </group>
        </group>
      </group>
    </>
  );
}
