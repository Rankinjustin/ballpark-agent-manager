// Screen-space tooltip for the player under the mouse: above the cursor, kept inside the window and off the HUD.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBallpark, useHover } from '../store';
import { Nameplate } from '../scene/PlayerFigure';
import { placements } from '../scene/placements';
import { statusText } from '../scene/drillLabels';
import { helperBadge, tipPosition } from './jobView';

export function HoverTip() {
  const hover = useHover((s) => s.hover);
  const state = useBallpark((s) => s.state);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const info = useMemo(() => {
    if (!hover || !state) return undefined;
    const pl = placements(state).find((x) => x.player.id === hover.id);
    if (!pl) return undefined;
    return { pl, helper: pl.assignment ? helperBadge(state, pl.assignment)?.text : undefined };
  }, [hover?.id, state]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !hover) { setPos(null); return; }
    const avoid = [...document.querySelectorAll('.hud-legend, .hud-title, .hud-hint, .card')]
      .map((n) => n.getBoundingClientRect());
    setPos(tipPosition(hover.x, hover.y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight,
      avoid));
  }, [hover, info]);
  if (!hover || !info) return null;
  const { pl, helper } = info;
  return (
    <div ref={ref} className="hover-tip" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
      <Nameplate p={pl.player} status={pl.status} target={pl.target} helper={helper}
        activity={statusText(pl.assignment)} />
    </div>
  );
}
