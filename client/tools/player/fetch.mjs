// Downloads the MakeHuman files (all CC0) that make.mjs needs into source/. From the big asset pack it reads only the files it needs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { basename } from 'node:path';

const RAW = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/';
const PACK = 'https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip';
const MACRO = 'targets/macrodetails/';
const SINGLE = ['3dobjs/base.obj', 'rigs/default_weights.mhw', 'eyes/materials/brown_eye.png',
  ...['caucasian', 'african', 'asian'].map((r) => `${MACRO}${r}-male-young.target`),
  ...['averagemuscle-minweight', 'averagemuscle-averageweight', 'averagemuscle-maxweight', 'maxmuscle-averageweight', 'maxmuscle-maxweight']
    .map((k) => `${MACRO}universal-male-young-${k}.target`),
  `${MACRO}height/male-young-averagemuscle-averageweight-maxheight.target`,
  `${MACRO}proportions/male-young-averagemuscle-averageweight-idealproportions.target`];
const FROM_PACK = /(clothes\/(male_casualsuit04|shoes05)\/.*\.(obj|mhclo|png)|eyes\/low-poly\/.*\.(obj|mhclo)|young_lightskinned_male_diffuse\.png)$/;

const out = new URL('./source/', import.meta.url);
mkdirSync(out, { recursive: true });
const save = (name, data) => { writeFileSync(new URL(basename(name), out), data); console.log(basename(name), data.length); };
const get = async (url, range) => {
  const r = await fetch(url, range ? { headers: { range: `bytes=${range[0]}-${range[1]}` } } : undefined);
  if (!r.ok || (range && r.status !== 206)) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
};

await Promise.all(SINGLE.map(async (f) => save(f, await get(RAW + f))));

// The zip's list of files is at its end; each entry says where the file starts.
const size = Number((await fetch(PACK, { method: 'HEAD' })).headers.get('content-length'));
const tail = await get(PACK, [size - 66000, size - 1]);
const end = tail.lastIndexOf(Buffer.from('504b0506', 'hex'));
const dir = await get(PACK, [tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 16) + tail.readUInt32LE(end + 12) - 1]);
for (let p = 0; p + 46 < dir.length;) {
  const n = dir.readUInt16LE(p + 28), name = dir.toString('utf8', p + 46, p + 46 + n);
  if (FROM_PACK.test(name)) {
    const at = dir.readUInt32LE(p + 42), head = await get(PACK, [at, at + 29]);
    const start = at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const data = await get(PACK, [start, start + dir.readUInt32LE(p + 20) - 1]);
    save(name, dir.readUInt16LE(p + 10) ? inflateRawSync(data) : data);
  }
  p += 46 + n + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
}
