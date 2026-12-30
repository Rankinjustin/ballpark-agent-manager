// Photographed surfaces (public/look, all public domain). A photo only adds detail to a painted colour: the shaders divide it by its
// average, so the plain colour shows until it is loaded, or when it can't be.
import * as THREE from 'three';
import { invalidate } from '@react-three/fiber';

/** Average colour of each photo, linear. */
const MEAN = {
  grass: [0.0603, 0.1091, 0.0226], clay: [0.4618, 0.3429, 0.1649], brick: [0.361, 0.2019, 0.1312],
  concrete: [0.4818, 0.4818, 0.4818],
} as const;
type Photo = keyof typeof MEAN;
type Normals = 'grass-normal' | 'clay-normal';
export const PHOTO_FILES = [...Object.keys(MEAN), 'grass-normal', 'clay-normal'].map((n) => `${n}.jpg`);

const uniforms = new Map<string, THREE.IUniform<THREE.Texture>>();

/** The photo as a shader uniform; one pixel of its average colour until it is there. */
function photo(name: Photo | Normals): THREE.IUniform<THREE.Texture> {
  const known = uniforms.get(name);
  if (known) return known;
  const colour = name in MEAN;
  const plain = new THREE.DataTexture(new Float32Array(colour ? [...MEAN[name as Photo], 1] : [0.5, 0.5, 1, 1]), 1, 1,
    THREE.RGBAFormat, THREE.FloatType);
  plain.needsUpdate = true;
  const u: THREE.IUniform<THREE.Texture> = { value: plain };
  new THREE.TextureLoader().load(`/look/${name}.jpg`, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    u.value = t;
    invalidate();
  });
  uniforms.set(name, u);
  return u;
}

const mean = (n: Photo) => `vec3(${MEAN[n].map((x) => x.toFixed(4)).join(', ')})`;
const rgb = (c: string) => `vec3(${new THREE.Color(c).toArray().map((x) => x.toFixed(4)).join(', ')})`;

/** Adds shader code to a material, with the world position as `vW`. */
function patch(m: THREE.MeshStandardMaterial, u: Record<string, THREE.IUniform>, declare: string, steps: [string, string][]) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${declare}`);
    for (const [at, code] of steps) s.fragmentShader = s.fragmentShader.replace(at, `${at}\n${code}`);
  };
  m.customProgramCacheKey = () => declare + steps.join();
  return m;
}

/** `paint`: a picture lying on the grass around the origin, `long` metres along z and `wide` metres along x, its left end at -z. */
export interface GroundMap { mask: THREE.Texture; x0: number; z0: number; size: number; paint?: { map: THREE.Texture; long: number; wide: number } }
const COLOURS = { clay: '#8c6048', track: '#6f4a37', grass: '#43672f', mown: '#51723d', concrete: '#6d6f73' };
export const CHALK = '#e9e6dc';

/**
 * The ground. The mask says what is where: red = dirt (full: infield clay, less: warning track), green = grass (full: mown toward
 * you, less: away from you), blue = chalk, black = concrete.
 */
export function groundMaterial({ mask, x0, z0, size, paint }: GroundMap): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ roughness: 1 }),
    { uMask: { value: mask }, uGrass: photo('grass'), uClay: photo('clay'), uGrassN: photo('grass-normal'), uClayN: photo('clay-normal'),
      ...(paint ? { uPaint: { value: paint.map } } : {}) },
    `uniform sampler2D uMask, uGrass, uClay, uGrassN, uClayN${paint ? ', uPaint' : ''};
    const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
    float grassy;`,
    [['#include <map_fragment>', `
    vec2 wp = vW.xz;
    // Two sizes of the same photo, one turned, so that its repeats don't show.
    vec3 g1 = texture2D(uGrass, wp / 1.9).rgb / ${mean('grass')};
    vec3 c1 = texture2D(uClay, wp / 2.6).rgb / ${mean('clay')};
    vec3 grassPhoto = mix(g1, texture2D(uGrass, TURN * wp / 6.7).rgb / ${mean('grass')}, 0.45);
    vec3 clayPhoto = mix(c1, texture2D(uClay, TURN * wp / 9.1).rgb / ${mean('clay')}, 0.4);
    // Ragged by a few centimetres where grass meets clay.
    vec2 at = wp + (vec2(g1.g, c1.r) - 1.0) * 0.08;
    vec4 mask = texture2D(uMask, vec2((at.x + ${x0.toFixed(1)}) / ${size.toFixed(1)}, 1.0 - (at.y - ${z0.toFixed(1)}) / ${size.toFixed(1)}));
    grassy = smoothstep(0.35, 0.55, mask.g);
    vec3 dirt = mix(${rgb(COLOURS.track)}, ${rgb(COLOURS.clay)}, smoothstep(0.75, 0.95, mask.r)) * pow(clayPhoto, vec3(1.5));
    vec3 grass = mix(${rgb(COLOURS.grass)}, ${rgb(COLOURS.mown)}, smoothstep(0.84, 0.96, mask.g)) * pow(grassPhoto, vec3(1.35));
    // Patches of wear and moisture, tens of metres wide.
    float wear = dot(texture2D(uGrass, TURN * wp / 47.0).rgb / ${mean('grass')} + texture2D(uClay, wp / 83.0).rgb / ${mean('clay')}, vec3(1.0 / 6.0));
    diffuseColor.rgb = mix(mix(${rgb(COLOURS.concrete)}, dirt, smoothstep(0.25, 0.45, mask.r)), grass, grassy) * mix(1.0, wear, 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${rgb(CHALK)}, mask.b * 0.8);${!paint ? '' : `
    vec4 paint = texture2D(uPaint, vec2(wp.y / ${paint.long.toFixed(1)} + 0.5, 0.5 + wp.x / ${paint.wide.toFixed(1)}));
    if (abs(wp.x) < ${(paint.wide / 2).toFixed(2)} && abs(wp.y) < ${(paint.long / 2).toFixed(2)}) diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb * pow(grassPhoto, vec3(0.7)), paint.a * 0.86);`}`],
    ['#include <normal_fragment_maps>', `
    vec2 bump = mix(texture2D(uClayN, wp / 2.6).xy, texture2D(uGrassN, wp / 1.9).xy, grassy) * 2.0 - 1.0;
    normal = normalize(normal + (viewMatrix * vec4(bump.x, 0.0, -bump.y, 0.0)).xyz * 0.9);`]]);
}

/** Walls and stands: brick where the painted colour is brick red, concrete on the rest. */
export function wallMaterial(params: THREE.MeshStandardMaterialParameters, centre = 45): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial(params), { uConcrete: photo('concrete'), uBrick: photo('brick') },
    'uniform sampler2D uConcrete, uBrick;',
    [['#include <color_fragment>', `
    vec3 facing = abs(normalize(cross(dFdx(vW), dFdy(vW))));
    vec2 along = vec2(atan(vW.x, vW.z - ${centre.toFixed(1)}) * 105.0, vW.y); // around the park, up
    vec2 at = facing.y > 0.6 ? vW.xz : along;
    vec3 concrete = texture2D(uConcrete, at / 3.1).rgb / ${mean('concrete')} * mix(vec3(1.0), texture2D(uConcrete, at / 24.0).rgb / ${mean('concrete')}, 0.8);
    float red = smoothstep(0.06, 0.16, diffuseColor.r - diffuseColor.b);
    diffuseColor.rgb = mix(diffuseColor.rgb * pow(concrete, vec3(1.4)), diffuseColor.rgb * texture2D(uBrick, along / 2.4).rgb / ${mean('brick')}, red);`]]);
}
