// The home sideline: benches, coolers and the medical tent.
import { BENCH, TENT } from './layout';
import { GREEN } from './paint';

const LONG = (BENCH.to - BENCH.from - 2) / 3;

export function Sideline() {
  return (
    <group>
      {[0, 1, 2].map((i) => (
        <group key={i} position={[BENCH.x, 0, BENCH.from + LONG / 2 + i * (LONG + 1)]}>
          <mesh position={[0, 0.24, 0]} castShadow receiveShadow><boxGeometry args={[0.62, 0.48, LONG]} /><meshStandardMaterial color="#e6e8e6" roughness={0.6} /></mesh>
          <mesh position={[-0.27, 0.72, 0]} castShadow><boxGeometry args={[0.1, 0.5, LONG]} /><meshStandardMaterial color="#e6e8e6" roughness={0.6} /></mesh>
          <mesh position={[0.32, 0.24, 0]}><boxGeometry args={[0.02, 0.3, LONG - 0.4]} /><meshStandardMaterial color={GREEN} roughness={0.7} /></mesh>
        </group>
      ))}
      {[-1.2, 0, 1.2].map((z) => (
        <mesh key={z} position={[BENCH.x + 0.1, 0.4, BENCH.to + 2.2 + z]} castShadow><cylinderGeometry args={[0.28, 0.25, 0.8, 16]} /><meshStandardMaterial color="#e8641b" roughness={0.5} /></mesh>
      ))}
      {/* The tent: blue, open toward the field. */}
      <group position={[TENT[0], 0, TENT[1]]}>
        {([[0, 1.1, -2.2, 2.6, 2.2, 0.04], [0, 1.1, 2.2, 2.6, 2.2, 0.04], [-1.3, 1.1, 0, 0.04, 2.2, 4.4]] as const).map(([x, y, z, w, h, d], i) => (
          <mesh key={i} position={[x, y, z]} castShadow receiveShadow><boxGeometry args={[w, h, d]} /><meshStandardMaterial color="#1f5fae" roughness={0.8} /></mesh>
        ))}
        <mesh position={[0, 2.62, 0]} rotation-y={Math.PI / 4} scale={[1.05, 1, 1.05]} castShadow><coneGeometry args={[2.35, 0.9, 4]} /><meshStandardMaterial color="#2a6fc4" roughness={0.8} flatShading /></mesh>
        <mesh position={[-0.2, 0.62, 0]} castShadow><boxGeometry args={[0.7, 0.12, 2]} /><meshStandardMaterial color="#dfe3e6" /></mesh>
      </group>
    </group>
  );
}
