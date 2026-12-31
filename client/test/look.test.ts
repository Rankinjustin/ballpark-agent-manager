import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fanGeometry, seatGeometry, sections } from '../src/scene/crowdParts';
import { PHOTO_FILES } from '../src/scene/photos';
import { bodyFiles, COACH } from '../src/scene/playerBody';

const dir = join(__dirname, '../public/look');

it('every picture and shape is in the repo with its source, and together they stay under 15 MB', () => {
  const files = readdirSync(dir).filter((f) => f !== 'SOURCES.txt');
  expect(files.sort()).toEqual([...PHOTO_FILES, ...bodyFiles('player'), ...bodyFiles('football'), 'sky.jpg', 'sky-light.hdr', 'packers-g.svg', COACH.picture].sort());
  const sources = readFileSync(join(dir, 'SOURCES.txt'), 'utf8');
  for (const f of files) expect(sources).toContain(f);
  expect(files.reduce((n, f) => n + statSync(join(dir, f)).size, 0)).toBeLessThan(15e6);
});

it('every seat is in exactly one section, and far shapes are the light ones', () => {
  const seats = Array.from({ length: 5000 }, (_, i) => ({ x: Math.sin(i) * 90, y: i % 25, z: 45 + Math.cos(i) * 90, yaw: 0 }));
  expect(sections(seats).flat().sort((a, b) => a.x - b.x)).toEqual([...seats].sort((a, b) => a.x - b.x));
  const triangles = (g: { attributes: Record<string, { count: number }> }) => g.attributes.position!.count / 3;
  expect(triangles(seatGeometry(false))).toBeLessThanOrEqual(20);
  expect(triangles(fanGeometry(false))).toBeLessThanOrEqual(18);
  expect(triangles(fanGeometry(true))).toBeGreaterThan(100);
});
