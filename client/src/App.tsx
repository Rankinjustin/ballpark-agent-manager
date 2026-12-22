import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerStatus } from '@bb/shared';
import { Ballpark } from './scene/Ballpark';
import { STATUS_COLOR } from './scene/PlayerFigure';
import { placements } from './scene/layout';
import { SidePanel } from './ui/SidePanel';
import { TeamPanel } from './ui/TeamPanel';
import { HoverTip } from './ui/HoverTip';
import { firstOpenDugoutPlayer, openDugoutCount } from './ui/jobView';
import { useBallpark, useConnection } from './store';

const LEGEND: [PlayerStatus, string][] = [
  ['idle', 'Idle'], ['working', 'Working'], ['waiting', 'Waiting'], ['testing', 'Testing'],
  ['done', 'Done'], ['error', 'Error'],
];

function Hud() {
  const state = useBallpark((s) => s.state);
  const connected = useConnection((s) => s.connected);
  const select = useBallpark((s) => s.select);
  const pl = state ? placements(state) : [];
  const count = (f: (t: string) => boolean) => pl.filter((p) => f(p.target)).length;
  const offField = new Set(['dugout', 'cage', 'bullpen', 'manager', 'umpire', 'trainer']);
  const onField = count((t) => !offField.has(t));
  const testing = count((t) => t === 'cage' || t === 'bullpen');
  const dugout = count((t) => t === 'dugout' || t === 'manager');
  const open = openDugoutCount(state);
  const openTeam = useBallpark((s) => s.setTeamOpen);
  const goToDugout = () => {
    const id = state && firstOpenDugoutPlayer(state);
    if (id) select(id); else openTeam(true);
  };
  return (
    <>
      <div className="hud-title">
        <div className="hud-mark" aria-hidden><span className="hud-ball" /></div>
        <div>
          <h1>Brewers Ballpark</h1>
          <div className="hud-sub">
            <span className={connected ? 'dot on' : 'dot'} />
            {connected ? 'Live' : 'Connecting…'}
            <span className="sep">·</span>{onField} on field
            <span className="sep">·</span>{testing} testing
            <span className="sep">·</span>{dugout} in dugout
          </div>
          {open > 0 && (
            <button className="hud-dugout" onClick={goToDugout} title="Fly to the dugout">
              {open} waiting on you in the dugout
            </button>
          )}
        </div>
      </div>
      <div className="hud-legend">
        {LEGEND.map(([k, label]) => (
          <span key={k}>
            <i style={{ background: STATUS_COLOR[k], boxShadow: `0 0 8px ${STATUS_COLOR[k]}` }} />{label}
          </span>
        ))}
      </div>
      <div className="hud-hint">Drag to orbit · right-drag to pan · scroll to zoom · click a player</div>
    </>
  );
}

export function App() {
  const select = useBallpark((s) => s.select);
  return (
    <>
      <Canvas shadows dpr={[1, 1.75]} gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ position: [0, 40, -46], fov: 45, near: 0.3, far: 3000 }}
        onCreated={({ gl, camera }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
          if (import.meta.env.DEV) Object.assign(window, { __gl: gl, __camera: camera });
        }}
        onPointerMissed={() => select(null)}>
        <Ballpark />
      </Canvas>
      <Hud />
      <TeamPanel />
      <SidePanel />
      <HoverTip />
    </>
  );
}
