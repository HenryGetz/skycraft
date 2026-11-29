import type { BiomeConfig } from '../types'
import { BIOMES } from './BiomeProgression'

/**
 * The one terrain height function. It exists twice on purpose:
 *
 * - `terrainHeight()` here, exact float64 JS, is the authority for gameplay:
 *   balloon clearance, terrain skimming, tree placement.
 * - `TERRAIN_FIELD_GLSL`, the same arithmetic in GLSL, displaces the vertex
 *   grid. Both use the identical integer lattice hash (`Math.imul` matches
 *   GLSL `uint` multiplication modulo 2^32), so the two surfaces agree to
 *   float rounding instead of "roughly".
 *
 * There is no terrain runtime: one 3.2 km vertex grid scrolls under the
 * balloon and everything is evaluated per vertex.
 */

/** Water plane height, metres: one plane for every biome. */
export const SEA_LEVEL = 0
/** Side length of the terrain grid, metres. */
export const TILE_SIZE = 4160
/** Grid segments per side: 161 x 161 vertices, the entire world. */
export const TILE_SEGMENTS = 160
/** Grid step in metres; also the snap step of the scrolling mesh. */
export const TILE_STEP = TILE_SIZE / TILE_SEGMENTS
/** Plane curvature: `y -= CURVATURE * max(0, d - CURVATURE_FLAT)^2`, metres. */
export const CURVATURE = 0.000011
/**
 * Distance from the camera inside which curvature is *not* applied, metres.
 * Bending the ground under the balloon is what made approaching hills pitch up
 * like ocean swells; the near field is flat and every consumer uses this same
 * 550 m threshold so the terrain, the sea and the trees cannot disagree.
 */
export const CURVATURE_FLAT = 550
/** Half-width of a biome cross-fade, metres. */
export const BIOME_BLEND = 300
/** Sample spacing used for the finite-difference normal, metres. */
export const NORMAL_STEP = 5

/**
 * Field constants. They are interpolated into the GLSL below, so the shader can
 * never drift from the JS again: one number, one place. (The last drift, a hard
 * coded `mix(-240, 20)` against a JS `lerp(-260, 70)`, put trees 50 m above the
 * water the GPU drew.)
 */
const WARP_AMP = 90
/** Continental mask: scale of the big wet/dry pattern. */
const LAND_SCALE = 0.00055
/** Minimum width of the coast ramp in mask units, so no shore is a cliff. */
const COAST_BAND = 0.13
/** Land the balloon always has under it: inner/outer half-width, metres. */
const CORRIDOR_INNER = 520
const CORRIDOR_OUTER = 1500
/** Mask the corridor floor is lifted to; 0.92 is lowland, not a plateau. */
const CORRIDOR_LIFT = 0.92
const LAND_OCTAVES = 3
const LAND_LO = 0.305
const LAND_HI = 0.63
/** Island envelope: the mask is gated by a second, larger noise so the map
 *  reads as archipelagos and fjords rather than evenly scattered specks. */
const ISLAND_FLOOR = 0.46
/** Ridged multifractal: scale, amplitude, sharpen exponent. */
const RIDGE_SCALE = 0.0005
const RIDGE_AMP = 640
const RIDGE_POW = 1.8
/** Broad roughness plus metre-scale relief so hills are not poured plastic. */
const DETAIL_SCALE = 0.004
const DETAIL_AMP = 16
const MICRO_SCALE = 0.011
const MICRO_AMP = 2.2
/**
 * Sea floor depth under the mask, and the dry-side rise above it. The floor
 * used to be -300 m against a 92 m coast: every shoreline was a 400 m wall.
 * A shallower floor halves the cliff and keeps the sea readable as water.
 */
const SEA_FLOOR = -120
const COAST_RISE = 64

/** Peak relief multiplier: the archipelago (640 m of relief) is 1.0. */
export function reliefOf(biome: BiomeConfig): number {
  return biome.heightScale / 640
}

/** Height above which slopes are snow-covered, metres. */
export function snowLineOf(biome: BiomeConfig): number {
  // The field peaks near `heightScale`, and its summits are broad domes: a
  // line at 1.05 painted most of every mountain white. Keep snow to the caps.
  return biome.heightScale * 1.24
}

/** 0..1 smootherstep, the exact curve GLSL `smoothstep` uses. */
function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Smooth relief multiplier at a world Z; matches `reliefAt` in the shader. */
export function reliefAt(worldZ: number): number {
  const distance = -worldZ
  let relief = reliefOf(BIOMES[0])
  for (let index = 1; index < BIOMES.length; index += 1) {
    const biome = BIOMES[index]
    relief += (reliefOf(biome) - relief) * smoothstep(biome.at - BIOME_BLEND, biome.at + BIOME_BLEND, distance)
  }
  return relief
}

/** Integer lattice hash shared with the GLSL version. */
function lattice(x: number, z: number): number {
  let h = Math.imul(x >>> 0, 1597334677) ^ Math.imul(z >>> 0, 3812015801)
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h ^= h >>> 13
  h = Math.imul(h, 3266489917)
  h ^= h >>> 16
  return (h >>> 8) / 16777215
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** 2D value noise in 0..1. */
function noise2(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = fade(x - ix)
  const fz = fade(z - iz)
  const a = lattice(ix, iz)
  const b = lattice(ix + 1, iz)
  const c = lattice(ix, iz + 1)
  const d = lattice(ix + 1, iz + 1)
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz)
}

/** Octave stack in 0..1, gain 0.5, lacunarity 2.03. */
function fbm(x: number, z: number, octaves: number): number {
  let sum = 0
  let amp = 0.5
  let norm = 0
  let px = x
  let pz = z
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += noise2(px, pz) * amp
    norm += amp
    amp *= 0.5
    px = px * 2.03 + 17.1
    pz = pz * 2.03 + 9.7
  }
  return sum / norm
}

/** Ridged multifractal in 0..1: sharp crests, folded valleys. */
function ridged(x: number, z: number): number {
  let sum = 0
  let amp = 0.55
  let norm = 0
  let px = x
  let pz = z
  // Three octaves: the third lands near 480 m, exactly the scale that reads as
  // ridgelines from the flight deck; at 26 m cells it still has 18 vertices per
  // wavelength, so it sharpens the crests instead of aliasing into a curtain.
  for (let octave = 0; octave < 3; octave += 1) {
    const n = 1 - Math.abs(noise2(px, pz) * 2 - 1)
    sum += Math.pow(n, 1.8) * amp
    norm += amp
    amp *= 0.46
    px = px * 2.07 + 31.3
    pz = pz * 2.07 + 7.9
  }
  return sum / norm
}

/**
 * Terrain height in metres. Sea level is 0; the field blends a continental
 * mask (islands vs. basins), an island envelope and a ridged multifractal, so
 * most of the visible tile is dry, sculpted land with jagged ridges well above
 * the 500 m flight deck.
 *
 * The same function is transcribed in `TERRAIN_FIELD_GLSL` from the constants
 * above, so the two can never disagree about where the shoreline is.
 */
export function terrainHeight(x: number, z: number): number {
  const relief = reliefAt(z)
  const wx = noise2(x * 0.0011 + 11.3, z * 0.0011 + 4.7)
  const wz = noise2(x * 0.0011 + 29.1, z * 0.0011 + 51.2)
  const warpedX = x + (wx - 0.5) * WARP_AMP
  const warpedZ = z + (wz - 0.5) * WARP_AMP

  // The envelope rides the warp noise that is already in hand, so the map is
  // grouped into archipelagos and fjords instead of evenly speckled islands.
  const envelope = LAND_LO - 0.02 + (ISLAND_FLOOR + (1 - ISLAND_FLOOR) * smoothstep(0.25, 0.75, wz)) * (LAND_HI - LAND_LO)
  const land = fbm(warpedX * LAND_SCALE, warpedZ * LAND_SCALE, LAND_OCTAVES)
  // A floor on the ramp width: where the island envelope pinched against
  // LAND_LO the mask jumped 0 -> 1 in ~150 m, which is a vertical coast.
  const mask = smoothstep(LAND_LO, Math.max(envelope, LAND_LO + COAST_BAND), land)
  // Flight path: guarantee land under the balloon instead of a dead-flat
  // basin, blended out to the open sea so the corridor is a valley, not a wall.
  const corridor = 1 - smoothstep(CORRIDOR_INNER, CORRIDOR_OUTER, Math.abs(warpedX))
  const range = ridged(warpedX * RIDGE_SCALE, warpedZ * RIDGE_SCALE)
  const detail = fbm(warpedX * DETAIL_SCALE, warpedZ * DETAIL_SCALE, 2) - 0.5
  const micro = noise2(warpedX * MICRO_SCALE + 3.1, warpedZ * MICRO_SCALE + 8.9) - 0.5

  // `pow` keeps the broad shoulders low and lets only the strong crests rise;
  // the micro octave breaks the ridges into rock shelves instead of clay.
  return (
    lerp(SEA_FLOOR, COAST_RISE, Math.max(mask, corridor * CORRIDOR_LIFT)) +
    Math.pow(range, RIDGE_POW) * RIDGE_AMP * Math.max(mask, corridor * CORRIDOR_LIFT) +
    detail * DETAIL_AMP * Math.max(mask, corridor * CORRIDOR_LIFT) +
    micro * MICRO_AMP * Math.max(mask, corridor * CORRIDOR_LIFT)
  ) * relief
}

/**
 * Upward component of the terrain normal; 1 is flat, 0 is vertical. Uses the
 * same finite difference the vertex shader runs.
 */
export function terrainNormalY(x: number, z: number): number {
  const height = terrainHeight(x, z)
  const dx = height - terrainHeight(x + NORMAL_STEP, z)
  const dz = height - terrainHeight(x, z + NORMAL_STEP)
  const step = NORMAL_STEP
  return step / Math.sqrt(dx * dx + dz * dz + step * step)
}

/** Biome pair around a run distance; `t` is the cross-fade weight. */
export interface BiomeStage {
  a: BiomeConfig
  b: BiomeConfig
  t: number
}

export function biomeStageAt(distance: number): BiomeStage {
  let index = 0
  for (let next = 1; next < BIOMES.length; next += 1) {
    if (distance >= BIOMES[next].at - BIOME_BLEND) index = next
  }
  if (index === 0) return { a: BIOMES[0], b: BIOMES[0], t: 0 }
  const a = BIOMES[index - 1]
  const b = BIOMES[index]
  return { a, b, t: smoothstep(b.at - BIOME_BLEND, b.at + BIOME_BLEND, distance) }
}

/**
 * `reliefAt` in GLSL, generated from the biome table so the shader can never
 * drift from the JS heights.
 */
function reliefGlsl(): string {
  return BIOMES.slice(1)
    .map(biome => {
      const low = (biome.at - BIOME_BLEND).toFixed(1)
      const high = (biome.at + BIOME_BLEND).toFixed(1)
      return `  relief += (${reliefOf(biome).toFixed(6)} - relief) * smoothstep(${low}, ${high}, d);`
    })
    .join('\n')
}

/**
 * GLSL transcription of the field above, plus the vertex colour ramp. Every
 * number here matches the JS in this file; the shader also owns the curvature
 * and aura-fog so the fragment stage is interpolation + one diffuse term.
 */
export const TERRAIN_FIELD_GLSL = /* glsl */ `
float lattice(ivec2 p) {
  uvec2 v = uvec2(p);
  uint h = v.x * 1597334677u ^ v.y * 3812015801u;
  h = (h ^ (h >> 15u)) * 2246822519u;
  h ^= h >> 13u;
  h *= 3266489917u;
  h ^= h >> 16u;
  return float(h >> 8u) / 16777215.0;
}

float fieldFade(float t) {
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

float fieldNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = vec2(fieldFade(f.x), fieldFade(f.y));
  ivec2 cell = ivec2(i);
  float a = lattice(cell);
  float b = lattice(cell + ivec2(1, 0));
  float c = lattice(cell + ivec2(0, 1));
  float d = lattice(cell + ivec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fieldFbm(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 3; i++) {
    if (i >= octaves) break;
    sum += fieldNoise(p) * amp;
    norm += amp;
    amp *= 0.5;
    p = p * 2.03 + vec2(17.1, 9.7);
  }
  return sum / max(norm, 1e-4);
}

float fieldRidged(vec2 p) {
  float sum = 0.0;
  float amp = 0.55;
  float norm = 0.0;
  for (int i = 0; i < 3; i++) {
    float n = 1.0 - abs(fieldNoise(p) * 2.0 - 1.0);
    sum += pow(n, ${RIDGE_POW.toFixed(3)}) * amp;
    norm += amp;
    amp *= 0.46;
    p = p * 2.07 + vec2(31.3, 7.9);
  }
  return sum / max(norm, 1e-4);
}

float reliefAt(float worldZ) {
  float d = -worldZ;
  float relief = 1.0;
${reliefGlsl()}
  return relief;
}

// Everything below is generated from the JS constants in this file. Do not
// hand-edit a number here: change the constant and both sides move together.
float terrainHeight(vec2 p) {
  float relief = reliefAt(p.y);
  float wx = fieldNoise(vec2(p.x * 0.0011 + 11.3, p.y * 0.0011 + 4.7));
  float wz = fieldNoise(vec2(p.x * 0.0011 + 29.1, p.y * 0.0011 + 51.2));
  vec2 warped = p + (vec2(wx, wz) - 0.5) * ${WARP_AMP.toFixed(3)};

  float envelope = ${(LAND_LO - 0.02).toFixed(5)} + (${ISLAND_FLOOR.toFixed(3)} + ${(1 - ISLAND_FLOOR).toFixed(3)} * smoothstep(0.25, 0.75, wz)) * ${(LAND_HI - LAND_LO).toFixed(5)};
  float land = fieldFbm(warped * ${LAND_SCALE.toFixed(6)}, ${LAND_OCTAVES});
  float mask = smoothstep(${LAND_LO.toFixed(5)}, max(envelope, ${(LAND_LO + 0.13).toFixed(5)}), land);
  float corridor = 1.0 - smoothstep(${CORRIDOR_INNER.toFixed(1)}, ${CORRIDOR_OUTER.toFixed(1)}, abs(warped.x));
  float cover = max(mask, corridor * ${CORRIDOR_LIFT.toFixed(3)});
  float range = fieldRidged(warped * ${RIDGE_SCALE.toFixed(6)});
  float detail = fieldFbm(warped * ${DETAIL_SCALE.toFixed(6)}, 2) - 0.5;
  float micro = fieldNoise(vec2(warped.x * ${MICRO_SCALE.toFixed(6)} + 3.1, warped.y * ${MICRO_SCALE.toFixed(6)} + 8.9)) - 0.5;

  return (
    mix(${SEA_FLOOR.toFixed(1)}, ${COAST_RISE.toFixed(1)}, cover) +
    pow(range, ${RIDGE_POW.toFixed(3)}) * ${RIDGE_AMP.toFixed(1)} * cover +
    detail * ${DETAIL_AMP.toFixed(1)} * cover +
    micro * ${MICRO_AMP.toFixed(1)} * cover
  ) * relief;
}
`
