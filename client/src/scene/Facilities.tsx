// Dugout, batting cage and bullpen structures, placed from the layout zones.
import { useMemo } from 'react';
import * as THREE from 'three';
import {
  BP_THROWER, BULLPEN_MOUND_LOCAL, BULLPEN_PLATE_LOCAL, TEE_NET_GAP, ZONES, teeSpot, type Zone,
} from './layout';
import { bpThrowerPose, penCatcherPose } from './drillMotion';
import { StaffFigure } from './PlayerFigure';
import { GOLD, NAVY, netTexture } from './textures';

function ZoneGroup({ zone, children }: { zone: Zone; children: React.ReactNode }) {
  return <group position={[zone.center[0], 0, zone.center[1]]} rotation-y={zone.yaw}>{children}</group>;
}

function useMats() {
  return useMemo(() => {
    const net = netTexture();
    net.repeat.set(40, 8);
    return {
      navy: new THREE.MeshStandardMaterial({ color: NAVY, roughness: 0.6 }),
      gold: new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.35, metalness: 0.35 }),
      steel: new THREE.MeshStandardMaterial({ color: '#b9c0c8', roughness: 0.3, metalness: 0.8 }),
      concrete: new THREE.MeshStandardMaterial({ color: '#8b8d92', roughness: 0.95 }),
      wood: new THREE.MeshStandardMaterial({ color: '#8a5a33', roughness: 0.7 }),
      pad: new THREE.MeshStandardMaterial({ color: '#0d1f3d', roughness: 0.85 }),
      net: new THREE.MeshStandardMaterial({ map: net, transparent: true, side: THREE.DoubleSide, depthWrite: false,
        roughness: 1, alphaTest: 0.05 }),
      bat: new THREE.MeshStandardMaterial({ color: '#d8b47a', roughness: 0.5 }),
    };
  }, []);
}

function Dugout({ m }: { m: ReturnType<typeof useMats> }) {
  const z = ZONES.dugout;
  const W = z.w + 1, D = z.d;
  const posts = useMemo(() => Array.from({ length: 14 }, (_, i) => -W / 2 + 0.5 + (i * (W - 1)) / 13), [W]);
  return (
    <ZoneGroup zone={z}>
      {/* Floor step, back wall, roof over the back half, side walls. */}
      <mesh material={m.concrete} position={[0, 0.04, 0]} receiveShadow><boxGeometry args={[W, 0.08, D + 0.6]} /></mesh>
      <mesh material={m.navy} position={[0, 1.4, -D / 2 - 0.15]} castShadow receiveShadow>
        <boxGeometry args={[W, 2.8, 0.3]} />
      </mesh>
      <mesh material={m.navy} position={[0, 2.85, -D / 2 + 0.7]} castShadow receiveShadow>
        <boxGeometry args={[W + 0.4, 0.22, 1.7]} />
      </mesh>
      <mesh material={m.gold} position={[0, 2.85, -D / 2 + 1.57]}><boxGeometry args={[W + 0.42, 0.24, 0.06]} /></mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={m.navy} position={[s * (W / 2 + 0.1), 1.4, -0.2]} castShadow>
          <boxGeometry args={[0.2, 2.8, D + 0.2]} />
        </mesh>
      ))}
      {/* Padded front lip and the rail. */}
      <mesh material={m.pad} position={[0, 0.45, D / 2 + 0.15]} castShadow receiveShadow>
        <boxGeometry args={[W, 0.9, 0.3]} />
      </mesh>
      <mesh material={m.gold} position={[0, 0.91, D / 2 + 0.15]}><boxGeometry args={[W, 0.03, 0.32]} /></mesh>
      <mesh material={m.steel} position={[0, 1.25, D / 2 + 0.05]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.035, 0.035, W, 10]} />
      </mesh>
      {posts.map((x) => (
        <mesh key={x} material={m.steel} position={[x, 1.07, D / 2 + 0.05]}>
          <cylinderGeometry args={[0.025, 0.025, 0.36, 8]} />
        </mesh>
      ))}
      {/* Bench, bat rack, helmet cubbies, water cooler. */}
      <mesh material={m.wood} position={[0, 0.48, -D / 2 + 0.35]} castShadow><boxGeometry args={[W - 2, 0.08, 0.45]} /></mesh>
      <mesh material={m.navy} position={[0, 0.24, -D / 2 + 0.35]}><boxGeometry args={[W - 2, 0.4, 0.3]} /></mesh>
      <BatRack x={-W / 2 + 2.2} z={-D / 2 + 0.12} m={m} />
      {Array.from({ length: 10 }, (_, i) => (
        <mesh key={i} material={m.navy} position={[3 + i * 0.42, 1.75, -D / 2 + 0.2]} castShadow>
          <sphereGeometry args={[0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      ))}
      <mesh material={m.wood} position={[5, 1.72, -D / 2 + 0.2]}><boxGeometry args={[4.5, 0.04, 0.35]} /></mesh>
      <mesh material={m.gold} position={[W / 2 - 1.2, 0.55, -D / 2 + 0.5]} castShadow>
        <cylinderGeometry args={[0.24, 0.22, 0.75, 16]} />
      </mesh>
      <mesh material={m.navy} position={[W / 2 - 1.2, 0.97, -D / 2 + 0.5]}>
        <cylinderGeometry args={[0.25, 0.25, 0.1, 16]} />
      </mesh>
    </ZoneGroup>
  );
}

function BatRack({ x, z, m }: { x: number; z: number; m: ReturnType<typeof useMats> }) {
  return (
    <group position={[x, 0, z]}>
      <mesh material={m.navy} position={[0, 0.9, 0.08]}><boxGeometry args={[2.4, 0.1, 0.18]} /></mesh>
      {Array.from({ length: 14 }, (_, i) => (
        <mesh key={i} material={m.bat} position={[-1.1 + i * 0.17, 0.5, 0.1]} rotation-x={-0.12}>
          <cylinderGeometry args={[0.03, 0.015, 0.86, 8]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Portable batting-practice cage ("turtle") rolled over home plate: a horseshoe of dark netting on a steel frame,
 * open toward the field, with a BP thrower behind an L-screen in front of the mound.
 */
function Turtle({ m }: { m: ReturnType<typeof useMats> }) {
  const R = 2.7, H = 3.4, open = 0.75; // open = half-angle of the field-side opening
  const start = open, len = Math.PI * 2 - 2 * open;
  const { side, roof, rim, wheel, frameMat, net } = useMemo(() => {
    const t = netTexture();
    t.repeat.set(36, 7);
    return {
      side: new THREE.CylinderGeometry(R, R * 1.06, H, 40, 1, true, start, len),
      roof: new THREE.CircleGeometry(R, 40, start - Math.PI / 2, len).rotateX(-Math.PI / 2),
      rim: new THREE.TorusGeometry(R, 0.06, 6, 48, len),
      wheel: new THREE.TorusGeometry(0.22, 0.07, 8, 16),
      frameMat: new THREE.MeshStandardMaterial({ color: '#1a1f27', roughness: 0.4, metalness: 0.6 }),
      net: new THREE.MeshStandardMaterial({ map: t, color: '#2a2f38', transparent: true, side: THREE.DoubleSide,
        depthWrite: false, alphaTest: 0.05, roughness: 1 }),
    };
  }, [len, start]);
  const posts = Array.from({ length: 7 }, (_, i) => start + (len * i) / 6);
  return (
    <group>
      <group position={[0, 0, -0.6]}>
        <mesh geometry={side} material={net} position={[0, H / 2, 0]} />
        <mesh geometry={roof} material={net} position={[0, H, 0]} />
        {/* Rims: torus arcs start on +x and run counter-clockwise in their own plane. */}
        {[0.08, H].map((y) => (
          <mesh key={y} geometry={rim} material={frameMat} position={[0, y, 0]}
            rotation={[-Math.PI / 2, 0, start - Math.PI / 2]} />
        ))}
        {posts.map((a) => (
          <group key={a} position={[R * Math.sin(a), 0, R * Math.cos(a)]}>
            <mesh material={frameMat} position={[0, H / 2, 0]} castShadow>
              <cylinderGeometry args={[0.05, 0.05, H, 8]} />
            </mesh>
            <mesh geometry={wheel} material={frameMat} position={[0, 0.25, 0]} rotation-y={a + Math.PI / 2} />
          </group>
        ))}
        {/* Gold trim along the opening. */}
        {[start, start + len].map((a) => (
          <mesh key={a} material={m.gold} position={[R * Math.sin(a), H / 2, R * Math.cos(a)]}>
            <cylinderGeometry args={[0.07, 0.07, H, 8]} />
          </mesh>
        ))}
      </group>
      {/* BP thrower behind an L-screen, in front of the mound. */}
      <group position={[BP_THROWER[0], 0, BP_THROWER[1]]}>
        <group position={[0, 0, -1.3]}>
          <mesh material={m.navy} position={[-0.5, 0.95, 0]}><boxGeometry args={[0.05, 1.9, 0.05]} /></mesh>
          <mesh material={m.navy} position={[0.5, 0.95, 0]}><boxGeometry args={[0.05, 1.9, 0.05]} /></mesh>
          <mesh material={m.navy} position={[0.75, 1.0, 0]}><boxGeometry args={[0.05, 1.0, 0.05]} /></mesh>
          <mesh material={m.navy} position={[0, 1.88, 0]}><boxGeometry args={[1.05, 0.05, 0.05]} /></mesh>
          <mesh material={m.net} position={[0, 0.95, 0]}><planeGeometry args={[1.0, 1.85]} /></mesh>
          <mesh material={m.net} position={[0.63, 0.25, 0]}><planeGeometry args={[0.26, 0.5]} /></mesh>
        </group>
        <StaffFigure name="Coach" number="" position={[0.55, 0, 0]} yaw={Math.PI} skin={3} look={2}
          works={{ spot: 'cage:0', pose: bpThrowerPose }} />
        <mesh material={m.navy} position={[1.5, 0.2, 0.4]}><cylinderGeometry args={[0.18, 0.15, 0.4, 14]} /></mesh>
      </group>
    </group>
  );
}

function Bullpen({ m }: { m: ReturnType<typeof useMats> }) {
  const z = ZONES.bullpen;
  const plate = BULLPEN_PLATE_LOCAL;
  return (
    <ZoneGroup zone={z}>
      {/* Back wall and a bench under a small canopy. */}
      <mesh material={m.navy} position={[0, 1.0, -z.d / 2 - 0.2]} castShadow receiveShadow>
        <boxGeometry args={[z.w, 2.0, 0.3]} />
      </mesh>
      <mesh material={m.gold} position={[0, 2.02, -z.d / 2 - 0.2]}><boxGeometry args={[z.w, 0.05, 0.32]} /></mesh>
      <mesh material={m.wood} position={[2, 0.45, -z.d / 2 + 0.4]} castShadow><boxGeometry args={[8, 0.08, 0.45]} /></mesh>
      <mesh material={m.navy} position={[2, 2.4, -z.d / 2 + 0.6]} castShadow><boxGeometry args={[9, 0.12, 1.6]} /></mesh>
      {[-2.3, 6.3].map((x) => (
        <mesh key={x} material={m.steel} position={[x, 1.2, -z.d / 2 + 1.25]}>
          <cylinderGeometry args={[0.05, 0.05, 2.4, 8]} />
        </mesh>
      ))}
      {/* Low rail on the field side. */}
      <mesh material={m.pad} position={[0, 0.5, z.d / 2 + 0.1]} castShadow><boxGeometry args={[z.w, 1.0, 0.2]} /></mesh>
      <mesh material={m.gold} position={[0, 1.01, z.d / 2 + 0.1]}><boxGeometry args={[z.w, 0.03, 0.22]} /></mesh>
      <StaffFigure name="Bullpen" number="" position={[plate[0] + 0.9, 0, plate[1]]} yaw={-Math.PI / 2} crouch={0.9}
        skin={2} look={1} works={{ spot: 'bullpen:0', pose: penCatcherPose }} />
      {/* Ball bucket by the mound. */}
      <mesh material={m.navy} position={[BULLPEN_MOUND_LOCAL[0] - 1.3, 0.2, BULLPEN_MOUND_LOCAL[1] - 1.4]}>
        <cylinderGeometry args={[0.18, 0.15, 0.4, 14]} />
      </mesh>
    </ZoneGroup>
  );
}

/** Tee and soft-toss net stations for working batting practice, in foul ground up the third-base line. */
function TeeStations({ m }: { m: ReturnType<typeof useMats> }) {
  return (
    <>
      {[0, 1].map((s) => {
        const [x, z] = teeSpot(s);
        return (
          <group key={s} position={[x, 0, z]}>
            {/* Tee just in front of the hitter, toward the net. */}
            <mesh material={m.pad} position={[0, 0.02, 0.55]}><boxGeometry args={[0.4, 0.04, 0.4]} /></mesh>
            <mesh material={m.pad} position={[0, 0.38, 0.55]}><cylinderGeometry args={[0.02, 0.03, 0.72, 8]} /></mesh>
            <mesh position={[0, 0.78, 0.55]}>
              <sphereGeometry args={[0.037, 12, 8]} />
              <meshStandardMaterial color="#f7f4ea" />
            </mesh>
            {/* Square net on a navy frame with splayed back legs. */}
            <group position={[0, 0, TEE_NET_GAP]}>
              <mesh material={m.net} position={[0, 1.15, 0]}><planeGeometry args={[2.0, 2.0]} /></mesh>
              {[[-1, 0], [1, 0]].map(([sx]) => (
                <mesh key={sx} material={m.navy} position={[sx! * 1.0, 1.1, 0]} castShadow>
                  <cylinderGeometry args={[0.03, 0.03, 2.2, 8]} />
                </mesh>
              ))}
              {[0.15, 2.15].map((y) => (
                <mesh key={y} material={m.navy} position={[0, y, 0]} rotation-z={Math.PI / 2}>
                  <cylinderGeometry args={[0.03, 0.03, 2.0, 8]} />
                </mesh>
              ))}
              {[-1, 1].map((sx) => (
                <mesh key={sx} material={m.navy} position={[sx * 1.0, 0.5, 0.45]} rotation-x={0.45}>
                  <cylinderGeometry args={[0.025, 0.025, 1.1, 6]} />
                </mesh>
              ))}
            </group>
          </group>
        );
      })}
    </>
  );
}

/** Trainer's room: a treatment table and a red beacon over it. Players in phase `trainer` stand here. */
function TrainerRoom({ m }: { m: ReturnType<typeof useMats> }) {
  const z = ZONES.trainer;
  return (
    <ZoneGroup zone={z}>
      <mesh material={m.concrete} position={[0, 0.03, 0]} receiveShadow><boxGeometry args={[z.w, 0.06, z.d]} /></mesh>
      <mesh material={m.navy} position={[0, 1.2, -z.d / 2 - 0.1]} castShadow><boxGeometry args={[z.w, 2.4, 0.2]} /></mesh>
      <mesh material={m.pad} position={[0, 0.7, -z.d / 2 + 0.6]} castShadow><boxGeometry args={[2.0, 0.12, 0.7]} /></mesh>
      {[-0.85, 0.85].map((x) => (
        <mesh key={x} material={m.steel} position={[x, 0.33, -z.d / 2 + 0.6]}>
          <cylinderGeometry args={[0.04, 0.04, 0.62, 8]} />
        </mesh>
      ))}
      {/* Red beacon on a post at the corner. */}
      <mesh material={m.steel} position={[z.w / 2 - 0.4, 1.3, -z.d / 2 + 0.3]}>
        <cylinderGeometry args={[0.05, 0.05, 2.6, 8]} />
      </mesh>
      <mesh position={[z.w / 2 - 0.4, 2.75, -z.d / 2 + 0.3]}>
        <sphereGeometry args={[0.22, 16, 12]} />
        <meshBasicMaterial color="#ff2a2a" toneMapped={false} />
      </mesh>
      <pointLight color="#ff3030" intensity={18} distance={9} position={[z.w / 2 - 0.4, 2.75, -z.d / 2 + 0.6]} />
    </ZoneGroup>
  );
}

export function Facilities() {
  const m = useMats();
  return (
    <group>
      <Dugout m={m} />
      <Turtle m={m} />
      <TeeStations m={m} />
      <Bullpen m={m} />
      <TrainerRoom m={m} />
    </group>
  );
}

