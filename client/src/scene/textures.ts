// Canvas-drawn textures: lettering, boards and nets. Photographed surfaces are in photos.ts.
import * as THREE from 'three';

export const NAVY = '#12284B';
export const GOLD = '#FFC52F';
export const CREAM = '#F3EEDF';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function toTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Deterministic pseudo-random numbers so textures look the same every load. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function fabric(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number) {
  const r = rng(seed);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x + r() * w, y + r() * h, 1 + r() * 3, 1);
  }
}

export function surname(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts[parts.length - 1] ?? name).toUpperCase();
}

/**
 * Jersey lettering: left half is the back (surname over a big number), right half is the front
 * (small chest number, worn on the left chest). The halves map onto the back and front panels.
 */
export function jerseyTexture(name: string, number: number | string, seed: number): THREE.CanvasTexture {
  const W = 256, H = 320;
  const [c, ctx] = canvas(W * 2, H);
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, W * 2, H);
  fabric(ctx, 0, 0, W * 2, H, seed);
  // Gold side piping.
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, 6, H);
  ctx.fillRect(W - 6, 0, 6, H);
  ctx.fillRect(W, 0, 6, H);
  ctx.fillRect(2 * W - 6, 0, 6, H);

  const sn = surname(name);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 44;
  ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  while (ctx.measureText(sn).width > W - 40 && size > 18) {
    size -= 2;
    ctx.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  }
  // Slight arch for the name bar.
  const chars = [...sn];
  const total = ctx.measureText(sn).width;
  let x = W / 2 - total / 2;
  for (const ch of chars) {
    const cw = ctx.measureText(ch).width;
    const mid = x + cw / 2;
    const dy = Math.pow((mid - W / 2) / (W / 2), 2) * 14;
    ctx.save();
    ctx.translate(mid, 48 + dy);
    ctx.rotate(((mid - W / 2) / (W / 2)) * 0.12);
    ctx.lineWidth = 4;
    ctx.strokeStyle = CREAM;
    ctx.strokeText(ch, 0, 0);
    ctx.fillStyle = GOLD;
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    x += cw;
  }

  const num = String(number);
  const drawNumber = (cx: number, cy: number, px: number) => {
    ctx.font = `900 ${px}px "Arial Black", Impact, sans-serif`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * 0.11;
    ctx.strokeStyle = CREAM;
    ctx.strokeText(num, cx, cy);
    ctx.lineWidth = px * 0.05;
    ctx.strokeStyle = NAVY;
    ctx.strokeText(num, cx, cy);
    ctx.fillStyle = GOLD;
    ctx.fillText(num, cx, cy);
  };
  drawNumber(W / 2, 185, num.length > 1 ? 150 : 170);
  // Front: chest number on the wearer's left (viewer's right).
  drawNumber(W + W * 0.7, 120, 64);
  // Front placket.
  ctx.fillStyle = GOLD;
  ctx.fillRect(W + W / 2 - 4, 0, 8, H);
  return toTexture(c);
}

/** Soft round glow, white; tint it with the material colour. */
export function glowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return toTexture(c);
}

/** Netting: thin light cords on transparent, tiling. */
export function netTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  ctx.strokeStyle = 'rgba(230,230,230,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(64, 64);
  ctx.moveTo(64, 0); ctx.lineTo(0, 64);
  ctx.stroke();
  return toTexture(c, { repeat: true });
}

/** LED panel: dark navy with a faint dot grid. */
export function ledTexture(w: number, h: number, dots: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#0a1830';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(80,120,190,0.18)';
  for (let y = dots / 2; y < h; y += dots) for (let x = dots / 2; x < w; x += dots) ctx.fillRect(x, y, 2, 2);
  return toTexture(c);
}

/** Ribbon board along the upper-deck fascia: navy with gold stripes and a repeating ball motif. */
export function ribbonTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 64);
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, '#0b1d3a');
  g.addColorStop(1, '#16315c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 64);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 4, 512, 4);
  ctx.fillRect(0, 56, 512, 4);
  ctx.font = '900 30px "Arial Black", Impact, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.fillText('BALLPARK', 160, 33);
  ctx.fillText('MILWAUKEE', 400, 33);
  // Ball motif between words.
  for (const x of [32, 282]) {
    ctx.fillStyle = CREAM;
    ctx.beginPath(); ctx.arc(x, 32, 14, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x - 16, 32, 12, -0.9, 0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 16, 32, 12, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke();
  }
  return toTexture(c, { repeat: true });
}

/** Outfield wall padding: navy panels, gold top line and distance markers in feet. */
export function fenceTexture(markers: { u: number; label: string }[]): THREE.CanvasTexture {
  const W = 4096, H = 128;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let x = 0; x < W; x += 24) ctx.fillRect(x, 10, 2, H - 10);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, W, 10);
  ctx.font = '900 64px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const m of markers) {
    const x = Math.min(W - 80, Math.max(80, m.u * W));
    ctx.fillStyle = GOLD;
    ctx.fillText(m.label, x, 72);
  }
  const t = toTexture(c);
  t.anisotropy = 16;
  return t;
}

/** One 16 m bay of the outer facade: brick, two arched windows, navy cornice with a gold line. Tiles in u. */
export function facadeTexture(): THREE.CanvasTexture {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#8f4f3a';
  ctx.fillRect(0, 0, W, H);
  const r = rng(3);
  for (let y = 0; y < H; y += 8) {
    const off = (y / 8) % 2 ? 0 : 12;
    for (let x = -off; x < W; x += 24) {
      ctx.fillStyle = `rgba(${120 + r() * 40},${55 + r() * 25},${40 + r() * 15},0.55)`;
      ctx.fillRect(x + 1, y + 1, 22, 6);
    }
  }
  // Cornice and base.
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, W, 54);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 54, W, 6);
  ctx.fillStyle = '#5d6168';
  ctx.fillRect(0, H - 40, W, 40);
  // Piers and arched windows.
  ctx.fillStyle = '#7a3f2e';
  ctx.fillRect(0, 60, 22, H - 100);
  ctx.fillRect(W - 22, 60, 22, H - 100);
  for (const cx of [W * 0.27, W * 0.73]) {
    const w = 150, top = 120, bottom = H - 70;
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, '#2c4a73');
    g.addColorStop(1, '#0f1d33');
    ctx.fillStyle = '#d8d2c2';
    ctx.beginPath();
    ctx.moveTo(cx - w / 2 - 8, bottom + 6);
    ctx.lineTo(cx - w / 2 - 8, top + w / 2);
    ctx.arc(cx, top + w / 2, w / 2 + 8, Math.PI, 0);
    ctx.lineTo(cx + w / 2 + 8, bottom + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, bottom);
    ctx.lineTo(cx - w / 2, top + w / 2);
    ctx.arc(cx, top + w / 2, w / 2, Math.PI, 0);
    ctx.lineTo(cx + w / 2, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,210,220,0.6)';
    ctx.lineWidth = 3;
    for (let k = 1; k < 4; k++) {
      ctx.beginPath(); ctx.moveTo(cx - w / 2 + (w * k) / 4, top + 20); ctx.lineTo(cx - w / 2 + (w * k) / 4, bottom); ctx.stroke();
    }
    for (let y = top + w / 2; y < bottom; y += 70) {
      ctx.beginPath(); ctx.moveTo(cx - w / 2, y); ctx.lineTo(cx + w / 2, y); ctx.stroke();
    }
  }
  return toTexture(c, { repeat: true });
}

/**
 * One 12 m bay of the outfield window wall, 46 m tall: a brick base with an arched opening, then a tall glass
 * curtain wall on green steel framing. Glass is part-transparent (alpha). Tiles in u.
 */
export function windowWallTexture(): THREE.CanvasTexture {
  const W = 256, H = 1024;
  const [c, ctx] = canvas(W, H);
  const base = Math.round(H * (9 / 46)); // brick base height in px
  const top = H - base;
  // Glass: sky-tinted panes, lighter toward the top.
  const g = ctx.createLinearGradient(0, 0, 0, top);
  g.addColorStop(0, 'rgba(196,222,232,0.55)');
  g.addColorStop(1, 'rgba(120,160,175,0.62)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, top);
  // Framing: heavy piers at the bay edges, mullions and transoms.
  ctx.fillStyle = '#5f8775';
  ctx.fillRect(0, 0, 14, top);
  ctx.fillRect(W - 14, 0, 14, top);
  for (let x = W / 4; x < W - 1; x += W / 4) ctx.fillRect(x - 2, 0, 4, top);
  for (let y = 0; y < top; y += 44) ctx.fillRect(0, y, W, 4);
  ctx.fillRect(0, 0, W, 10);
  ctx.fillRect(0, top - 12, W, 12);
  // Brick base with an arched gate.
  ctx.fillStyle = '#8f4f3a';
  ctx.fillRect(0, top, W, base);
  const r = rng(11);
  for (let y = top; y < H; y += 8) {
    const off = ((y - top) / 8) % 2 ? 0 : 12;
    for (let x = -off; x < W; x += 24) {
      ctx.fillStyle = `rgba(${120 + r() * 40},${55 + r() * 25},${40 + r() * 15},0.55)`;
      ctx.fillRect(x + 1, y + 1, 22, 6);
    }
  }
  ctx.fillStyle = '#d8d2c2';
  ctx.fillRect(0, top, W, 8);
  const aw = 120, ab = H - 6, at = top + 40;
  ctx.fillStyle = '#d8d2c2';
  ctx.beginPath();
  ctx.moveTo(W / 2 - aw / 2 - 8, ab); ctx.lineTo(W / 2 - aw / 2 - 8, at + aw / 2);
  ctx.arc(W / 2, at + aw / 2, aw / 2 + 8, Math.PI, 0); ctx.lineTo(W / 2 + aw / 2 + 8, ab); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1d2a33';
  ctx.beginPath();
  ctx.moveTo(W / 2 - aw / 2, ab); ctx.lineTo(W / 2 - aw / 2, at + aw / 2);
  ctx.arc(W / 2, at + aw / 2, aw / 2, Math.PI, 0); ctx.lineTo(W / 2 + aw / 2, ab); ctx.closePath();
  ctx.fill();
  return toTexture(c, { repeat: true });
}

/** Right-field LED board: generic line score grid and a city name, no team or sponsor marks. */
export function sideBoardTexture(): THREE.CanvasTexture {
  const W = 768, H = 320;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#0a1830';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(80,120,190,0.16)';
  for (let y = 3; y < H; y += 6) for (let x = 3; x < W; x += 6) ctx.fillRect(x, y, 2, 2);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, W, 8);
  ctx.fillRect(0, H - 8, W, 8);
  ctx.font = '900 64px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MILWAUKEE', W / 2, 70);
  ctx.font = '700 30px "Courier New", monospace';
  ctx.fillStyle = CREAM;
  const cols = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'R', 'H', 'E'];
  cols.forEach((t, i) => ctx.fillText(t, 150 + i * 50, 150));
  for (const [row, y] of [['AWAY', 205], ['HOME', 255]] as const) {
    ctx.textAlign = 'left';
    ctx.fillText(row, 24, y);
    ctx.textAlign = 'center';
    for (let i = 0; i < cols.length; i++) ctx.fillText('-', 150 + i * 50, y);
  }
  return toTexture(c);
}
