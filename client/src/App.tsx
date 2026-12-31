import { Component, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerStatus } from '@bb/shared';
import { Ballpark } from './scene/Ballpark';
import { STATUS_COLOR } from './scene/PlayerFigure';
import { placements, STANDING } from './scene/placements';
import { SPORT } from './scene/sport';
import { Cards } from './ui/Cards';
import { SidePanel } from './ui/SidePanel';
import { HoverTip } from './ui/HoverTip';
import { NEW_JOB, projectKey, useBallpark, useConnection } from './store';

const LEGEND: [PlayerStatus, string][] = [
  ['idle', 'Idle'], ['working', 'Working'], ['waiting', 'Waiting'], ['testing', 'Testing'],
  ['done', 'Done'], ['error', 'Error'],
];

function Hud() {
  const state = useBallpark((s) => s.state);
  const connected = useConnection((s) => s.connected);
  const pl = state ? placements(state) : [];
  const { words, testSpots } = SPORT;
  const testing = pl.filter((p) => testSpots.has(p.target)).length;
  const onField = pl.filter((p) => !STANDING.has(p.target)).length - testing;
  const resting = pl.filter((p) => p.target === 'dugout').length;
  return (
    <>
      <div className="hud-title">
        <div className="hud-mark" aria-hidden><span className="hud-ball" /></div>
        <div>
          <h1>{words.title}</h1>
          <div className="hud-sub">
            <span className={connected ? 'dot on' : 'dot'} />
            {connected ? 'Live' : 'Connecting…'}
            <span className="sep">·</span>{onField} on field
            <span className="sep">·</span>{testing} testing
            <span className="sep">·</span>{resting} {words.resting}
          </div>
        </div>
      </div>
      <div className="hud-legend">
        {LEGEND.map(([k, label]) => (
          <span key={k}>
            <i style={{ background: STATUS_COLOR[k], boxShadow: `0 0 8px ${STATUS_COLOR[k]}` }} />{label}
          </span>
        ))}
      </div>
      <div className="hud-hint">Drag to orbit · right-drag to pan · scroll to zoom · click a player or {words.manager}</div>
    </>
  );
}

/** Without 3D (graphics blocked, or the driver is gone) the cards still have to work. */
class Scene extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p className="no-scene" role="alert">The 3D view can't start: this browser has no graphics (WebGL) right now. The buttons and cards on the left still work. Reload the page to try again.</p>
      : this.props.children;
  }
}

/** A click beside the players closes the panel, but not a form that is being filled in. */
function clickedField() {
  const { selected, select } = useBallpark.getState();
  if (selected !== NEW_JOB && !selected?.startsWith(projectKey(''))) select(null);
}

export function App() {
  return (
    <>
      <Scene><Canvas frameloop="demand" shadows dpr={[1, 1.75]} gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ position: SPORT.camera.from, fov: 45, near: 0.3, far: 3000 }}
        onCreated={({ gl, camera }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 0.8;
          if (import.meta.env.DEV) Object.assign(window, { __gl: gl, __camera: camera });
        }}
        onPointerMissed={clickedField}>
        <Ballpark />
      </Canvas></Scene>
      <Hud />
      <Cards />
      <SidePanel />
      <HoverTip />
    </>
  );
}
