import type { BiomeConfig, BiomeId, WeatherStateId } from '../types'

/**
 * Geological templates and the distance schedule that unlocks them.
 * Palettes are the runtime's full 16-key terrain palette in linear RGB;
 * heights and depths are metres, distances are metres.
 *
 * `heightScale` is the peak relief of the noise field, so it sets how tall the
 * ranges read against the 500 m flight deck. The shoreline is the shared
 * `SEA_LEVEL` in TerrainField for every biome. `fog` is per-metre haze density
 * (`1 - exp(-(density * distance)^2)`).
 */
export const BIOMES: readonly BiomeConfig[] = [
  {
    id: 'archipelago',
    name: 'Sunlit Archipelago',
    at: 0,
    seed: 7717,
    heightScale: 640,
    fog: 0.00016,
    palette: {
      deep: [0.035, 0.16, 0.26],
      shallow: [0.16, 0.41, 0.44],
      sand: [0.410, 0.363, 0.238],
      dune: [0.436, 0.370, 0.238],
      dryGrass: [0.4, 0.4, 0.2],
      grass: [0.22, 0.33, 0.11],
      forest: [0.08, 0.17, 0.06],
      jungle: [0.05, 0.17, 0.05],
      swamp: [0.1, 0.15, 0.08],
      tundra: [0.34, 0.33, 0.27],
      redRock: [0.42, 0.26, 0.17],
      redRock2: [0.55, 0.4, 0.24],
      rock: [0.230, 0.216, 0.187],
      rockHi: [0.299, 0.292, 0.265],
      snow: [0.9, 0.93, 0.96],
      foam: [0.84, 0.92, 0.95]
    },
    weathers: ['clear', 'clear', 'cloudy', 'clear'],
    blurb: 'Sunlit Archipelago \u2014 cliff coves and warm water'
  },
  {
    id: 'inlets',
    name: 'Emerald Mountain Inlets',
    at: 3000,
    seed: 22933,
    heightScale: 900,
    fog: 0.00024,
    palette: {
      deep: [0.03, 0.13, 0.19],
      shallow: [0.12, 0.34, 0.35],
      sand: [0.344, 0.317, 0.224],
      dune: [0.363, 0.323, 0.224],
      dryGrass: [0.33, 0.36, 0.17],
      grass: [0.17, 0.31, 0.1],
      forest: [0.05, 0.16, 0.06],
      jungle: [0.04, 0.15, 0.05],
      swamp: [0.07, 0.13, 0.07],
      tundra: [0.3, 0.31, 0.27],
      redRock: [0.36, 0.26, 0.2],
      redRock2: [0.48, 0.36, 0.26],
      rock: [0.194, 0.209, 0.187],
      rockHi: [0.258, 0.272, 0.252],
      snow: [0.88, 0.91, 0.94],
      foam: [0.8, 0.9, 0.93]
    },
    weathers: ['cloudy', 'drizzle', 'fog', 'cloudy'],
    blurb: 'Emerald Mountain Inlets \u2014 fjord mist and crosswinds'
  },
  {
    id: 'alpine',
    name: 'Alpine Ranges & Peaks',
    at: 7000,
    seed: 48017,
    heightScale: 750,
    fog: 0.00013,
    palette: {
      deep: [0.02, 0.08, 0.13],
      shallow: [0.07, 0.24, 0.27],
      sand: [0.330, 0.297, 0.211],
      dune: [0.350, 0.304, 0.205],
      dryGrass: [0.34, 0.33, 0.2],
      grass: [0.16, 0.26, 0.1],
      forest: [0.05, 0.13, 0.06],
      jungle: [0.04, 0.11, 0.05],
      swamp: [0.07, 0.11, 0.07],
      tundra: [0.32, 0.31, 0.26],
      redRock: [0.4, 0.24, 0.16],
      redRock2: [0.52, 0.36, 0.23],
      rock: [0.216, 0.209, 0.194],
      rockHi: [0.299, 0.299, 0.286],
      snow: [0.93, 0.95, 0.98],
      foam: [0.82, 0.88, 0.92]
    },
    weathers: ['clear', 'lightSnow', 'clear', 'snow'],
    blurb: 'Alpine Ranges \u2014 golden ridges and thermal updrafts'
  },
  {
    id: 'stormspires',
    name: 'Storm Spires',
    at: 12000,
    seed: 61229,
    heightScale: 700,
    fog: 0.00028,
    palette: {
      deep: [0.015, 0.055, 0.085],
      shallow: [0.05, 0.17, 0.19],
      sand: [0.238, 0.224, 0.172],
      dune: [0.257, 0.238, 0.178],
      dryGrass: [0.24, 0.23, 0.15],
      grass: [0.13, 0.19, 0.1],
      forest: [0.04, 0.09, 0.05],
      jungle: [0.03, 0.08, 0.045],
      swamp: [0.05, 0.08, 0.055],
      tundra: [0.24, 0.24, 0.21],
      redRock: [0.3, 0.2, 0.14],
      redRock2: [0.4, 0.29, 0.19],
      rock: [0.158, 0.151, 0.144],
      rockHi: [0.224, 0.224, 0.218],
      snow: [0.88, 0.9, 0.93],
      foam: [0.7, 0.78, 0.82]
    },
    weathers: ['rain', 'heavyRain', 'storm', 'blizzard'],
    blurb: 'Storm Spires \u2014 jagged cliffs and lightning fronts'
  },
  {
    id: 'aurora',
    name: 'Aurora Reach',
    at: 18000,
    seed: 83341,
    heightScale: 950,
    fog: 0.00019,
    palette: {
      deep: [0.02, 0.055, 0.08],
      shallow: [0.06, 0.19, 0.23],
      sand: [0.264, 0.264, 0.238],
      dune: [0.290, 0.283, 0.251],
      dryGrass: [0.28, 0.26, 0.24],
      grass: [0.12, 0.16, 0.16],
      forest: [0.04, 0.07, 0.08],
      jungle: [0.035, 0.07, 0.075],
      swamp: [0.05, 0.075, 0.07],
      tundra: [0.3, 0.31, 0.29],
      redRock: [0.3, 0.22, 0.19],
      redRock2: [0.4, 0.31, 0.27],
      rock: [0.173, 0.173, 0.202],
      rockHi: [0.245, 0.252, 0.286],
      snow: [0.89, 0.92, 0.97],
      foam: [0.78, 0.86, 0.9]
    },
    weathers: ['sandstorm', 'aurora', 'clear', 'aurora'],
    blurb: 'Aurora Reach \u2014 polar night and sandstorm veils'
  }
] as const

const UNLOCK_KEY = 'skycraft.biomes'

export function biomeAt(distance: number): BiomeConfig {
  let current = BIOMES[0]
  for (const biome of BIOMES) {
    if (distance >= biome.at) current = biome
  }
  return current
}

/** Forward speed: smooth exponential ramp towards a floor that keeps rising. */
export function speedFor(distance: number): number {
  const base = 34
  const ramp = 1 - Math.exp(-distance / 5200)
  return base + 104 * ramp + Math.min(28, distance * 0.00035)
}

/** Deterministic weather rotation inside a biome. */
export function weatherAt(biome: BiomeConfig, distance: number, time: number): WeatherStateId {
  const slot = Math.floor((distance / speedFor(distance) + time) / 24)
  return biome.weathers[Math.abs(slot) % biome.weathers.length]
}

export function readUnlocked(): BiomeId[] {
  try {
    const raw = window.localStorage.getItem(UNLOCK_KEY)
    if (raw == null) return [BIOMES[0].id]
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [BIOMES[0].id]
    return parsed.filter((id): id is BiomeId => BIOMES.some(b => b.id === id))
  } catch {
    return [BIOMES[0].id]
  }
}

export function unlockBiome(id: BiomeId): BiomeId[] {
  const unlocked = new Set(readUnlocked())
  unlocked.add(id)
  const list = [...unlocked]
  try {
    window.localStorage.setItem(UNLOCK_KEY, JSON.stringify(list))
  } catch {
    // storage can be unavailable in private mode
  }
  return list
}
