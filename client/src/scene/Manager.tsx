// The manager: stands on the field at the home-plate end of the dugout, where players with dugout items come to him.
// Clicking him opens his panel; a bubble shows when he needs the owner.
import { Html } from '@react-three/drei';
import { useBallpark } from '../store';
import { goalWaits } from '../ui/jobView';
import { MANAGER_LOCAL, ZONES, zoneToWorld } from './layout';
import { StaffFigure } from './PlayerFigure';

const [MX, MZ] = zoneToWorld(ZONES.dugout, ...MANAGER_LOCAL);
const cursor = (c: string) => () => { document.body.style.cursor = c; };

export function Manager() {
  const waits = useBallpark((s) => goalWaits(s.state?.goal));
  const setOpen = useBallpark((s) => s.setTeamOpen);
  // Faces the huddle, which forms on the field side (dugout-local +z).
  return (
    <group onClick={(e) => { e.stopPropagation(); setOpen(true); }} onPointerOver={cursor('pointer')} onPointerOut={cursor('auto')}>
      <StaffFigure name="Skipper" number="" position={[MX, 0, MZ]} yaw={ZONES.dugout.yaw} skin={0} />
      {/* The figure's parts are thin: an invisible box makes him easy to click. */}
      <mesh position={[MX, 1, MZ]}>
        <boxGeometry args={[1, 2.1, 1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {waits && (
        <Html position={[MX, 2.7, MZ]} center zIndexRange={[9, 0]} style={{ pointerEvents: 'none' }}>
          <div className="bubble">{waits}</div>
        </Html>
      )}
    </group>
  );
}
