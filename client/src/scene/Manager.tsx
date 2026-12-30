// The manager: a figure on the field where the players rest. Players with a card line up in front of him, and
// clicking him opens the job form.
import { NEW_JOB, useBallpark } from '../store';
import { StaffFigure } from './PlayerFigure';
import { SPORT } from './sport';

const cursor = (c: string) => () => { document.body.style.cursor = c; };

export function Manager() {
  const select = useBallpark((s) => s.select);
  const { at: [x, z], yaw, name } = SPORT.manager;
  return (
    <group onClick={(e) => { e.stopPropagation(); select(NEW_JOB); }} onPointerOver={cursor('pointer')} onPointerOut={cursor('auto')}>
      <StaffFigure name={name} number="" position={[x, 0, z]} yaw={yaw} skin={0} look={2} />
      {/* The figure's parts are thin: an invisible box makes him easy to click. */}
      <mesh position={[x, 1, z]}>
        <boxGeometry args={[1, 2.1, 1]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
