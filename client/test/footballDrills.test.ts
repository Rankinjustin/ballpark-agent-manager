// The football drills (spec 05, F5): the ball meets hands and foot, sled and dummies are hit where they stand, and everybody has room.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { loadRoster, withCallUps } from '@bb/shared';
import { AT, BALL, drillMove, drillsFor, DUMMY_R, makeScene, PAD, PERIOD, sceneFrame, testStation, type FootballDrill, type FootballScene } from '../src/scene/football/drills';
import { football } from '../src/scene/football/football';
import { onField, POSTS, TESTING } from '../src/scene/football/layout';
import { handPoint, newPose, toePoint, type Pose } from '../src/scene/pose';
import { fromSpot, newSceneFrame, type SceneActor } from '../src/scene/scene';

const roster = loadRoster('packers2026'), p = roster[0]!, DRILLS = Object.keys(PERIOD) as FootballDrill[];
const scene = (k: FootballDrill, slot = 0) => makeScene(k, p, slot)!;
const frame = (s: FootballScene, t: number) => sceneFrame(s, t, newSceneFrame());
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const mine = (q: Pose) => [handPoint(q, false, false, [0, 0, 0]), handPoint(q, false, true, [0, 0, 0])];
const his = (a: SceneActor) => mine(a.pose).map((h) => fromSpot(a.p, a.yaw, h, [0, 0, 0]));

describe('football drills', () => {
  it('every group works on its own drill, and tests at the goal posts', () => {
    const by = (pos: string) => roster.find((x) => x.position === pos)!;
    expect(drillsFor(by('OL'))[0]).toBe('sled');
    expect(['QB', 'K', 'WR', 'OL'].map((x) => testStation(by(x)))).toEqual(['net', 'fieldGoal', 'endZone', 'endZone']);
    for (const x of withCallUps(roster, 'football')) for (let seed = 0; seed < 4; seed++) for (const testing of [true, false]) {
      expect(football.words.spots[football.workSpot(x, testing, seed, [])], `${x.name}`).toBeTruthy();
    }
  });

  it.each(DRILLS)('%s: goes round without a jump', (k) => {
    const s = scene(k), T = PERIOD[k], dt = 1 / 240;
    let was = frame(s, 0);
    for (let t = dt; t <= T * 1.01; t += dt) {
      const now = frame(s, t), b = now.balls[0]!, a = was.balls[0]!;
      if (a.on && b.on) expect(far(a.p, b.p) / dt, `ball at ${t.toFixed(2)}`).toBeLessThan(38);
      expect(far(was.player.root, now.player.root) / dt, `player at ${t.toFixed(2)}`).toBeLessThan(9.5);
      expect(Math.abs(was.player.armSwing - now.player.armSwing) % 2 / dt, `arm at ${t.toFixed(2)}`).toBeLessThan(6);
      now.actors.forEach((x, i) => { if (x.on) expect(far(was.actors[i]!.p, x.p) / dt, `helper at ${t.toFixed(2)}`).toBeLessThan(9.5); });
      was = now;
    }
  });

  const CATCHES: [FootballDrill, number, 'me' | 'him'][] = [['dropBack', AT.dropBack.arrive, 'him'], ['dropBack', AT.dropBack.home, 'me'], ['route', AT.route.arrive, 'me'], ['route', AT.route.home, 'him'],
    ['endZone', AT.route.arrive, 'me'], ['backpedal', AT.backpedal.arrive, 'me'], ['backpedal', AT.backpedal.home, 'him'], ['catch', AT.catch.arrive, 'him'], ['catch', AT.catch.arrive + PERIOD.catch / 2, 'me'],
    ['snap', AT.snap.arrive, 'him'], ['snap', AT.snap.home, 'me'], ['punt', AT.punt.arrive, 'him']];
  it.each(CATCHES)('%s: the ball is between two hands at %s s (%s)', (k, t, who) => {
    const f = frame(scene(k), t), hands = who === 'me' ? mine(f.player) : his(f.actors[0]!);
    for (const h of hands) expect(far(h, f.balls[0]!.p)).toBeLessThan(0.16);
    expect(far(hands[0]!, hands[1]!)).toBeLessThan(0.3);
  });

  it.each(['kick', 'fieldGoal', 'punt'] as const)('%s: the foot meets the ball', (k) => {
    const t = AT[k].foot, f = frame(scene(k), t);
    expect(far(toePoint(f.player, [0, 0, 0]), f.balls[0]!.p)).toBeLessThan(0.2);
  });

  it('a field goal goes between the posts, over the bar', () => {
    const s = scene('fieldGoal');
    let last = [0, 0, 0];
    for (let t = AT.fieldGoal.foot; t < AT.fieldGoal.down; t += 0.01) {
      const b = frame(s, t).balls[0]!.p;
      if (last[2]! < POSTS && b[2] >= POSTS) { expect(Math.abs(b[0])).toBeLessThan(2.7); expect(b[1]).toBeGreaterThan(3.3); return; }
      last = [...b];
    }
    expect.unreachable();
  });

  it('the sled and the dummies are hit where they stand, and give way as far as he pushes', () => {
    for (const k of ['sled', 'tackle', 'shuffle'] as const) {
      const s = scene(k), g = s.gear!.find((x) => x.kind !== 'bag')!, front = g.z - (k === 'sled' ? PAD : DUMMY_R), q = newPose();
      const ahead = (t: number) => { drillMove(k, t, q); return k === 'sled' ? mine(q)[0]![2]! : q.root[2] + 0.12; };
      for (let t = 0; t < AT[k].hit; t += 0.05) expect(ahead(t), `${k} ${t}`).toBeLessThan(front + 0.03);
      expect(ahead(AT[k].hit) - front, k).toBeGreaterThan(-0.2);
      expect(Math.abs(q.root[0] - g.x), k).toBeLessThan(0.05);
      const f = frame(s, AT[k].off - 0.1);
      expect(f.tilt, k).toBeGreaterThan(0.1);
      expect(f.tilt, k).toBeLessThan(0.75);
      expect(Math.abs(frame(s, PERIOD[k] - 0.01).tilt), k).toBeLessThan(0.03);
    }
  });

  it('nobody runs into another group, and all stay inside the wall', () => {
    const at: { who: string; x: number; z: number }[] = [];
    for (const k of DRILLS) for (let slot = 0; slot < 8; slot++) {
      const who = `${k}:${slot}`, s = makeScene(k, p, slot);
      if (!s) { expect(slot).toBeGreaterThanOrEqual(TESTING[k]!); const [x, , z] = football.anchorFor(k, p, slot); at.push({ who, x, z }); continue; }
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const f = frame(s, (i / 40) * PERIOD[k]);
        for (const q of [f.player.root, ...(k === 'catch' ? [] : f.actors.filter((a) => a.on).map((a) => a.p)), ...(s.gear ?? []).map((g) => [g.x, 0, g.z])]) {
          const [x, , z] = s.toWorld([q[0]!, 0, q[2]!], [0, 0, 0]), key = `${x!.toFixed(1)} ${z!.toFixed(1)}`;
          if (!seen.has(key)) { seen.add(key); at.push({ who, x: x!, z: z! }); }
        }
      }
    }
    for (const a of at) expect(onField(a.x, a.z), `${a.who} ${a.x} ${a.z}`).toBe(true);
    const close = new Map<string, number>();
    at.forEach((a, i) => { for (let j = i + 1; j < at.length; j++) { const b = at[j]!, d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 0.8 && a.who !== b.who) close.set(`${a.who} ${b.who}`, Math.min(d, close.get(`${a.who} ${b.who}`) ?? 9)); } });
    expect([...close]).toEqual([]);
  });

  it('a ball on the ground lies on it', () => {
    for (const k of DRILLS) for (let t = 0; t < PERIOD[k]; t += 0.02) { const b = frame(scene(k), t).balls[0]!; if (b.on) expect(b.p[1], `${k} ${t}`).toBeGreaterThan(BALL.r - 0.01); }
  });
});

it('no words of baseball in football (F8): not in its names, and not written out in the page', () => {
  const BASEBALL = /ballpark|dugout|bullpen|skipper|baseball|brewers/i;
  expect(JSON.stringify(football.words, (k, v) => (k === 'spots' ? Object.values(v as object) : v))).not.toMatch(BASEBALL);
  const src = join(__dirname, '../src'), files = [...readdirSync(join(src, 'ui')).map((f) => `ui/${f}`), 'App.tsx', 'scene/Ballpark.tsx', 'scene/Scoreboard.tsx', 'scene/PlayerFigure.tsx'];
  for (const f of files) {
    const texts: string[] = [], look = (n: ts.Node) => {
      // Sentences only: a single word is a name inside the code. The label on GitHub is the same in both sports.
      if ((ts.isLiteralExpression(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n)) && !ts.isImportDeclaration(n.parent) && n.text.trim().includes(' ')) texts.push(n.text);
      ts.forEachChild(n, look);
    };
    look(ts.createSourceFile(f, readFileSync(join(src, f), 'utf8'), ts.ScriptTarget.Latest, true));
    expect(texts.filter((t) => BASEBALL.test(t.replace('"ballpark"', ''))), f).toEqual([]);
  }
});
