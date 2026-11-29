/** Shared contracts between the flight model, world, weather and UI. */

/** Linear RGB triple. */
export type Rgb = readonly [number, number, number]

/**
 * Terrain palette shared by the biome table and the vertex shader. The keys are
 * the classic elevation bands; the GPU uses sand/grass/forest/rock/rockHi/snow
 * and the water layer uses shallow/deep/foam.
 */
export interface TerrainPalette {
  deep: Rgb
  shallow: Rgb
  sand: Rgb
  dune: Rgb
  dryGrass: Rgb
  grass: Rgb
  forest: Rgb
  jungle: Rgb
  swamp: Rgb
  tundra: Rgb
  redRock: Rgb
  redRock2: Rgb
  rock: Rgb
  rockHi: Rgb
  snow: Rgb
  foam: Rgb
}

export type GraphicsTier = 'high' | 'medium'

export type WeatherStateId =
  | 'clear'
  | 'cloudy'
  | 'drizzle'
  | 'rain'
  | 'heavyRain'
  | 'storm'
  | 'lightSnow'
  | 'snow'
  | 'blizzard'
  | 'fog'
  | 'sandstorm'
  | 'aurora'

/** Everything the renderers and systems read for the current weather. */
export interface WeatherParams {
  rain: number
  snow: number
  dust: number
  lightning: number
  /** 0 calm .. 1 whiteout */
  skyDarkness: number
  /** Wind multiplier relative to the base breeze. */
  wind: number
  fogDensity: number
  fogColor: number
  zenithColor: number
  /** Middle stop of the vertical sky gradient, so blue and warm never meet. */
  midColor: number
  horizonColor: number
  sunIntensity: number
  ambientIntensity: number
  groundFog: number
  /** Screen-space water droplets on the lens. */
  wetLens: number
  /** Screen-space frost at the edges. */
  frost: number
  /** Neutral white light, used by the cloud deck. */
  exposure: number
}

export type BiomeId =
  | 'archipelago'
  | 'inlets'
  | 'alpine'
  | 'stormspires'
  | 'aurora'

export interface BiomeConfig {
  id: BiomeId
  name: string
  /** Distance in metres at which the biome takes over. */
  at: number
  seed: number
  heightScale: number
  /** Complete runtime terrain palette, linear RGB triples. */
  palette: TerrainPalette
  /** Weather states this biome cycles through. */
  weathers: readonly WeatherStateId[]
  /** Per-metre haze density (1 - exp(-(density * distance)^2)). */
  fog: number
  /** Toast copy shown on first entry. */
  blurb: string
}

export interface FlightState {
  /** Double-precision distance flown, metres. */
  distance: number
  speed: number
  /** World altitude, metres. */
  altitude: number
  /** -1 left edge .. 1 right edge of the corridor. */
  lateral: number
  /** Metres per second, positive up. */
  climb: number
  /** 0..1 burner throttle. */
  burner: number
  paused: boolean
  muted: boolean
  best: number
  tier: GraphicsTier
  biome: BiomeId
  weather: WeatherStateId
  /** Debuff timers, seconds. */
  frostDebuff: number
  boost: number
}

export interface HudSnapshot {
  distance: number
  best: number
  altitude: number
  speed: number
  biome: string
  weather: string
  muted: boolean
  paused: boolean
}
