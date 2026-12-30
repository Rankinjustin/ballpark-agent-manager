// Live text on the scoreboard. Rendered inside the board's group (local +z faces the camera's first place).
import { useMemo } from 'react';
import { Text } from '@react-three/drei';
import { useBallpark } from '../store';
import { scoreboardLines } from './scoreboardLines';
import { SPORT } from './sport';

const MAX_LINES = 5;
const FONT = '/fonts/kenpixel.ttf';

export function ScoreboardText({ width: w, height: h, colour = '#ffc52f' }: { width: number; height: number; colour?: string }) {
  const state = useBallpark((s) => s.state);
  const text = useMemo(() => (state ? scoreboardLines(state, state.roster, MAX_LINES) : null), [state]);
  const body = text
    ? (text.lines.length ? text.lines.join('\n') : 'NO ONE ON THE JOB') + (text.more ? `\n+${text.more} MORE` : '')
    : 'CONNECTING...';
  return (
    <group position={[0, 0, 1.25]}>
      <Text font={FONT} position={[0, h / 2 - 1.4, 0]} fontSize={1.05} color="#ffffff" anchorX="center" anchorY="middle"
        maxWidth={w - 2}>
        {text ? text.counts : SPORT.words.title.toUpperCase()}
      </Text>
      <Text font={FONT} position={[-w / 2 + 1.2, h / 2 - 3.1, 0]} fontSize={1.3} lineHeight={1.15} color={colour}
        anchorX="left" anchorY="top" maxWidth={w - 2} whiteSpace="nowrap">
        {body}
      </Text>
    </group>
  );
}
