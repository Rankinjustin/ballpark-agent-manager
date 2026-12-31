// What is painted or printed in the football stadium: the field's lines and letters, name bands, boards and the outer wall.
import * as THREE from 'three';
import { invalidate } from '@react-three/fiber';
import { rng, surname, toTexture } from '../textures';
import { BORDER, END_LINE, GOAL_LINE, SIDELINE, YD } from './layout';

export const GREEN = '#203731';
export const GOLD = '#FFB612';
/** The green steel and cladding of the buildings. */
export const STEEL = '#2f4a3e';
const FONT = '"Arial Black", Impact, sans-serif';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

let logo: Promise<HTMLImageElement> | undefined;
/** Draws the team's logo onto a canvas once it is loaded; without it the spot stays plain. */
export function withLogo(tex: THREE.Texture, draw: (img: HTMLImageElement) => void): void {
  logo ??= new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = fail;
    img.src = '/look/packers-g.svg';
  });
  logo.then((img) => { draw(img); tex.needsUpdate = true; invalidate(); }, () => {});
}
/** Width over height of the logo. */
export const LOGO_SHAPE = 173 / 114;

/** The painted field covers this many metres north to south and east to west, borders included. */
export const PAINT = { long: 121, wide: 60.5 };

/** Lines, numbers and letters on nothing: they lie on the grass. The canvas runs north to south, with west at its bottom. */
export function fieldPaint(): THREE.CanvasTexture {
  const W = 4096, H = 2048, s = W / PAINT.long;
  const [c, ctx] = canvas(W, H);
  const tex = toTexture(c);
  tex.anisotropy = 16;
  ctx.setTransform(s, 0, 0, s, W / 2, H / 2); // metres: x = south, y = west
  const WHITE = '#f1f1ea', L = 0.12;
  ctx.fillStyle = ctx.strokeStyle = WHITE;
  const bar = (x: number, y: number, w: number, h: number) => ctx.fillRect(x - w / 2, y - h / 2, w, h);
  // Border, goal lines, a line every 5 yards, and a tick every yard at the sidelines and at the hash marks.
  ctx.lineWidth = BORDER;
  ctx.strokeRect(-END_LINE - BORDER / 2, -SIDELINE - BORDER / 2, 2 * END_LINE + BORDER, 2 * SIDELINE + BORDER);
  for (const e of [-1, 1]) bar(e * GOAL_LINE, 0, 0.2, 2 * SIDELINE);
  for (let y = -49; y < 50; y++) {
    if (y % 5 === 0) bar(y * YD, 0, L, 2 * SIDELINE - 0.4);
    else for (const side of [-1, 1]) { bar(y * YD, side * 2.82, L, 0.61); bar(y * YD, side * (SIDELINE - 0.5), L, 0.61); }
  }
  for (const e of [-1, 1]) bar(e * (GOAL_LINE - 2 * YD), 0, L, 0.9); // where a try is snapped
  // Dashes around the bench areas: white, then gold.
  for (const [off, colour, w] of [[3.4, WHITE, 0.12], [4.6, GOLD, 0.3]] as const) {
    ctx.fillStyle = colour;
    for (const side of [-1, 1]) for (let x = -34; x <= 34; x += 1.6) bar(x, side * (SIDELINE + off), 0.8, w);
  }
  // Numbers, 6 ft high and 12 yards in, each side to be read from its own sideline, with an arrow toward the nearer goal line.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const side of [-1, 1]) for (let y = -40; y <= 40; y += 10) {
    ctx.save();
    ctx.translate(y * YD, side * (SIDELINE - 12 * YD));
    if (side < 0) ctx.rotate(Math.PI);
    ctx.fillStyle = WHITE;
    ctx.font = `900 24px ${FONT}`;
    ctx.scale(0.1, 0.107); // capitals of a 24 px font are about 17 px high
    const [tens, zero] = [String(5 - Math.abs(y) / 10), '0'];
    ctx.fillText(tens, -10.5, 0); ctx.fillText(zero, 10.5, 0);
    const dir = Math.sign(y) * side;
    if (dir) { ctx.beginPath(); ctx.moveTo(dir * 27, -8.5); ctx.lineTo(dir * 20.5, -11.5); ctx.lineTo(dir * 20.5, -5.5); ctx.fill(); }
    ctx.restore();
  }
  // End zones: gold letters with a white edge, their tops pointing away from the field.
  for (const [end, word] of [[-1, 'GREEN BAY'], [1, 'PACKERS']] as const) {
    ctx.save();
    ctx.translate(end * (GOAL_LINE + 5 * YD), 0);
    ctx.rotate(end * Math.PI / 2);
    ctx.font = `900 100px ${FONT}`;
    const m = ctx.measureText(word), high = m.actualBoundingBoxAscent;
    ctx.scale(38 / m.width, 5.4 / high);
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 3;
    ctx.lineWidth = 9;
    ctx.strokeStyle = WHITE;
    ctx.strokeText(word, 0, high / 2);
    ctx.fillStyle = '#d9a012';
    ctx.fillText(word, 0, high / 2);
    ctx.restore();
  }
  withLogo(tex, (img) => { ctx.setTransform(s, 0, 0, s, W / 2, H / 2); ctx.drawImage(img, -4.6, -4.6 / LOGO_SHAPE, 9.2, 9.2 / LOGO_SHAPE); });
  return tex;
}

/** Block digits as lines on a field 4 wide and 7 high, with cut corners. */
const DIGITS = ['M1 0H3L4 1V6L3 7H1L0 6V1ZM1 0H2', 'M.6 1L2 0V7M.4 7H3.6', 'M0 1.8V1L1 0H3L4 1V2.6L0 6V7H4', 'M0 1.5V1L1 0H3L4 1V2.6L3.2 3.4H1.5M3.2 3.4L4 4.2V6L3 7H1L0 6V5.5', 'M3 7V0L0 4.6V5.2H4.4',
  'M4 0H0V3H3L4 4V6L3 7H1L0 6V5.4', 'M4 1.6V1L3 0H1L0 1V6L1 7H3L4 6V4L3 3H0', 'M0 0H4V1L1.6 7', 'M1 0H3L4 1V2.4L3.1 3.4L4 4.4V6L3 7H1L0 6V4.4L.9 3.4L0 2.4V1ZM.9 3.4H3.1', 'M0 5.4V6L1 7H3L4 6V1L3 0H1L0 1V3L1 4H4'];
function blockNumber(ctx: CanvasRenderingContext2D, number: number | string, x: number, y: number, high: number) {
  const text = String(number), LINE = 1.75, step = 6.5;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(high / (7 + LINE), high / (7 + LINE));
  ctx.translate(-((text.length - 1) * step) / 2 - 2, -3.5);
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = LINE;
  ctx.miterLimit = 3;
  for (const d of text) { ctx.stroke(new Path2D(DIGITS[Number(d)])); ctx.translate(step, 0); }
  ctx.restore();
}

/**
 * What lies on a player's outfit: name and number on the back, the number on the chest, and below them the helmet's logo and the number on
 * the shoulders. client/tools/player/football.mjs says which part goes where.
 */
export function footballLetters(name: string, number: number | string): THREE.CanvasTexture {
  const [c, ctx] = canvas(768, 768), tex = toTexture(c);
  ctx.scale(0.75, 0.75); // 1024 units to the picture; a metre is 1422 units across and 1455 up, 2560 for the lower parts
  ctx.fillStyle = '#f2f0e8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  /** Block letters `high` units high around (x, y). */
  const write = (text: string, x: number, y: number, high: number, wide: number, space = 0) => {
    ctx.save();
    ctx.font = '900 100px "Arial Black", Impact, sans-serif';
    ctx.letterSpacing = `${space}px`;
    const m = ctx.measureText(text), tall = m.actualBoundingBoxAscent, w = (m.width * high) / tall;
    ctx.translate(x, y + high / 2);
    ctx.scale((high / tall) * Math.min(1, wide / w), high / tall);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  write(surname(name), 256, 112, 66, 400, 6);
  blockNumber(ctx, number, 256, 350, 290);
  blockNumber(ctx, number, 768, 330, 290);
  blockNumber(ctx, number, 768, 832, 170);
  withLogo(tex, (img) => ctx.drawImage(img, 256 - 160, 832 - 160 / LOGO_SHAPE, 320, 320 / LOGO_SHAPE));
  return tex;
}

/** On a coach's jacket: the team's name on the back (left half of the picture), the logo on his chest. */
export function jacketLetters(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 640);
  const tex = toTexture(c);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4f1e8';
  ctx.font = `900 74px ${FONT}`;
  ctx.fillText('PACKERS', 256, 190);
  withLogo(tex, (img) => ctx.drawImage(img, 830, 170, 124, 124 / LOGO_SHAPE));
  return tex;
}

/** A dark green band with gold words, one after the other. It is `metres` long and repeats. */
export function nameBand(words: readonly string[], metres: number, high: number, colour = GOLD): THREE.CanvasTexture {
  const W = 4096, H = Math.round((W / metres) * high);
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#1b2f28';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = colour;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${H * 0.5}px ${FONT}`;
  // Longer words get more room.
  const room = words.map((w) => w.length + 3), all = room.reduce((a, b) => a + b);
  let x = 0;
  words.forEach((w, i) => { const own = (room[i]! / all) * W; ctx.fillText(w, x + own / 2, H * 0.54, own * 0.92); x += own; });
  return toTexture(c, { repeat: true });
}

/** Letters on a steel frame, on nothing. */
export function signTexture(text: string): THREE.CanvasTexture {
  const W = 1024, H = 128;
  const [c, ctx] = canvas(W, H);
  ctx.strokeStyle = '#20302a';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 6, W - 6, H - 12);
  for (let x = 0; x < W; x += 64) { ctx.beginPath(); ctx.moveTo(x, H - 6); ctx.lineTo(x + 32, 6); ctx.lineTo(x + 64, H - 6); ctx.stroke(); }
  ctx.font = `900 92px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#1b2f28';
  ctx.strokeText(text, W / 2, H / 2 + 4, W * 0.94);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, W / 2, H / 2 + 4, W * 0.94);
  return toTexture(c);
}

/** The logo in the middle of a plain field of colour. `fill`: how much of the width it takes. */
export function logoPanel(w: number, h: number, colour: string, fill: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, w, h);
  const tex = toTexture(c);
  withLogo(tex, (img) => { const lw = w * fill, lh = lw / LOGO_SHAPE; ctx.drawImage(img, (w - lw) / 2, (h - lh) / 2, lw, lh); });
  return tex;
}

/** A window front, 8 m of it: four panes between green frames. It mirrors the sky, so the panes themselves are dark. */
export function glassTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = '#3c5a4d';
  ctx.fillRect(0, 0, 512, 256);
  const r = rng(11);
  for (let i = 0; i < 4; i++) {
    const g = ctx.createLinearGradient(0, 0, 0, 256), k = r() * 18;
    g.addColorStop(0, `rgb(${120 + k},${142 + k},${146 + k})`);
    g.addColorStop(1, `rgb(${52 + k},${64 + k},${66 + k})`);
    ctx.fillStyle = g;
    ctx.fillRect(i * 128 + 6, 10, 116, 72);
    ctx.fillRect(i * 128 + 6, 90, 116, 156);
  }
  return toTexture(c, { repeat: true });
}

/** One 16 m bay of the outer wall: brick piers, green steel and tall dark glass. Tiles in u. */
export function outerWall(): THREE.CanvasTexture {
  const W = 512, H = 1024;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#5f8573';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#8fb0ba');
  g.addColorStop(1, '#43585f');
  ctx.fillStyle = g;
  for (const [y, h] of [[90, 230], [370, 250], [670, 260]] as const) for (let k = 0; k < 4; k++) ctx.fillRect(112 + k * 98, y, 90, h);
  // Brick: the piers at both ends of the bay, and the base.
  const r = rng(5);
  const bricks = (x0: number, y0: number, w: number, h: number) => {
    ctx.fillStyle = '#b5654e';
    ctx.fillRect(x0, y0, w, h);
    for (let y = 0; y < h; y += 8) for (let x = (y / 8) % 2 ? 0 : -12; x < w; x += 24) {
      ctx.fillStyle = `rgba(${160 + r() * 50},${76 + r() * 30},${58 + r() * 20},0.5)`;
      ctx.fillRect(x0 + Math.max(0, x + 1), y0 + y + 1, Math.min(22, w - x - 1), 6);
    }
  };
  bricks(0, 60, 52, H - 60); bricks(W - 52, 60, 52, H - 60); bricks(0, H - 70, W, 70);
  ctx.fillStyle = '#d8d2c2';
  for (const x of [0, W - 52]) { ctx.fillRect(x, 60, 52, 12); ctx.fillRect(x, H - 84, 52, 12); }
  return toTexture(c, { repeat: true });
}
