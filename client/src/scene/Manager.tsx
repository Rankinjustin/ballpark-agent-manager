// The manager: a figure on the field at the home-plate end of the dugout, where players with dugout items come to him.
import { MANAGER_LOCAL, ZONES, zoneToWorld } from './layout';
import { StaffFigure } from './PlayerFigure';

const [MX, MZ] = zoneToWorld(ZONES.dugout, ...MANAGER_LOCAL);

export function Manager() {
  // Faces the huddle, which forms on the field side (dugout-local +z).
  return <StaffFigure name="Skipper" number="" position={[MX, 0, MZ]} yaw={ZONES.dugout.yaw} skin={0} />;
}
