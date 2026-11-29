import type { BiomeConfig } from '../types'
import { BIOMES } from './BiomeProgression'

/**
 * Climate cross-fade.
 *
 * Each biome keeps the relief, shoreline and palette the terrain pass measured
 * against the real sampler; this module only *interpolates* those values across
 * a 600 m band so a boundary arrives as a slow swell rather than a one-frame
 * snap. Seed and identity flip at the midpoint, which is also where the water
 * layer is swapped, so mid-band steps never mix two shorelines.
 */

/** Half-width of the fade band before a boundary, metres. */
const TRANSITION_HALF = 300

/**
 * Horizon haze multiplier. The biome table's densities were tuned for a clear
 * alpine look and left the last terrain chunk about half visible at 3 km, which
 * is exactly where the streaming edge lives. This pushes the exponential-squared
 * fog to ~95% by the far ring, so chunks dissolve into the horizon long before
 * their boundary can be seen, and adds the warm depth of a hazy afternoon.
 */
const HAZE = 2.6
const HAZE_MIN = 0.0004
const HAZE_MAX = 0.00075

function haze(density: number): number {
  return Math.min(HAZE_MAX, Math.max(HAZE_MIN, density * HAZE))
}

export type PaletteKey = keyof BiomeConfig['palette']

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

/** Linear interpolation of two biome templates over the shared world template. */
export function blendBiome(from: BiomeConfig, to: BiomeConfig, t: number): BiomeConfig {
  if (t <= 0) return withTemplate(from)
  if (t >= 1) return withTemplate(to)
  const entries = (Object.keys(from.palette) as PaletteKey[]).map(key => {
    const a = from.palette[key]
    const b = to.palette[key]
    return [key, [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)] as [number, number, number]]
  })
  const palette = Object.fromEntries(entries) as BiomeConfig['palette']
  const target = t < 0.5 ? from : to
  return {
    ...target,
    heightScale: lerp(from.heightScale, to.heightScale, t),
    fog: lerp(haze(from.fog), haze(to.fog), t),
    palette,
    blurb: to.blurb
  }
}

function withTemplate(biome: BiomeConfig): BiomeConfig {
  const fog = haze(biome.fog)
  if (biome.fog === fog) return biome
  return { ...biome, fog }
}

/**
 * Biome for a given distance, already cross-faded through the transition band
 * that leads into the next climate zone.
 */
export function blendedBiomeAt(distance: number): BiomeConfig {
  const from = BIOMES.find(biome => biome.at <= distance) ?? BIOMES[0]
  const next = BIOMES.find(biome => biome.at > distance)
  if (next == null) return withTemplate(from)
  const start = next.at - TRANSITION_HALF
  if (distance < start) return withTemplate(from)
  const t = smooth(Math.min(1, (distance - start) / (TRANSITION_HALF * 2)))
  return blendBiome(from, next, t)
}
