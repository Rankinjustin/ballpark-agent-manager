import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { cards } from '@bb/shared';
import type { PlayerStatus } from '@bb/shared';
import { Ballpark } from './scene/Ballpark';
import { STATUS_COLOR } from './scene/PlayerFigure';
import { placements } from './scene/layout';
import { SidePanel } from './ui/SidePanel';
import { HoverTip } from './ui/HoverTip';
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
  const waiting = state ? cards(state) : [];
  // The panel of the lead also shows what his helpers ask.
  const goToFirst = () => {
    const c = waiting[0];
    const lead = c?.jobId ? 'job:' + c.jobId : c?.sessionId;
    select(state?.assignments.find((a) => a.sessionId === lead)?.playerId ?? null);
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
          {waiting.length > 0 && (
            <button className="hud-dugout" onClick={goToFirst} title="Fly to him">
              {waiting.length} waiting on you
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
      <SidePanel />
      <HoverTip />
    </>
  );
}
