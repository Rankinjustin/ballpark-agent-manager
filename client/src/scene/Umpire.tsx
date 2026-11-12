// The plate umpire behind the batting cage over home plate: finished manager jobs report to him.
import { UMPIRE } from './layout';
import { StaffFigure } from './PlayerFigure';

export function Umpire() {
  return (
    <group>
      <StaffFigure name="Ump" number="" position={[UMPIRE[0], 0, UMPIRE[1]]} yaw={0} skin={2} />
      {/* Black chest protector and mask, so he reads as the umpire and not a coach. */}
      <mesh position={[UMPIRE[0], 1.3, UMPIRE[1] + 0.17]} castShadow>
        <boxGeometry args={[0.42, 0.5, 0.08]} />
        <meshStandardMaterial color="#15171c" roughness={0.6} />
      </mesh>
      <mesh position={[UMPIRE[0], 1.68, UMPIRE[1] + 0.13]}>
        <boxGeometry args={[0.22, 0.22, 0.05]} />
        <meshStandardMaterial color="#15171c" roughness={0.4} metalness={0.4} />
      </mesh>
    </group>
  );
}
