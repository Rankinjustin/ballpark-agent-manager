// The manager: a figure on the field at the home-plate end of the dugout. Players with a card line up in front of him, and
// clicking him opens the job form.
import { NEW_JOB, useBallpark } from '../store';
import { MANAGER, MANAGER_YAW } from './layout';
import { StaffFigure } from './PlayerFigure';

const cursor = (c: string) => () => { document.body.style.cursor = c; };

export function Manager() {
  const select = useBallpark((s) => s.select);
  return (
    <group onClick={(e) => { e.stopPropagation(); select(NEW_JOB); }} onPointerOver={cursor('pointer')} onPointerOut={cursor('auto')}>
      <StaffFigure name="Skipper" number="" position={[MANAGER[0], 0, MANAGER[1]]} yaw={MANAGER_YAW} skin={0} look={2} />
      {/* The figure's parts are thin: an invisible box makes him easy to click. */}
      <mesh position={[MANAGER[0], 1, MANAGER[1]]}>
        <boxGeometry args={[1, 2.1, 1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
