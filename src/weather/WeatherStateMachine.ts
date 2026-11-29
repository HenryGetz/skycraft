import { Color, MathUtils } from 'three'

import type { BiomeId, WeatherParams, WeatherStateId } from '../types'

interface Profile {
  rain: number
  snow: number
  dust: number
  fog: number
  lightning: number
  skyDark: number
  wind: number
  sun: number
  ambient: number
  wetLens: number
  frost: number
  groundFog: number
}

/** Twelve states from the CK42BB parameter table, one object each. */
const PROFILES: Record<WeatherStateId, Profile> = {
  clear: { rain: 0, snow: 0, dust: 0, fog: 0.00005, lightning: 0, skyDark: 0, wind: 0.5, sun: 1.5, ambient: 0.4, wetLens: 0, frost: 0, groundFog: 0 },
  cloudy: { rain: 0, snow: 0, dust: 0, fog: 0.0002, lightning: 0, skyDark: 0.2, wind: 0.8, sun: 0.8, ambient: 0.55, wetLens: 0, frost: 0, groundFog: 0.05 },
  drizzle: { rain: 0.3, snow: 0, dust: 0, fog: 0.0004, lightning: 0, skyDark: 0.3, wind: 0.7, sun: 0.6, ambient: 0.5, wetLens: 0.15, frost: 0, groundFog: 0.3 },
  rain: { rain: 0.7, snow: 0, dust: 0, fog: 0.0006, lightning: 0.1, skyDark: 0.5, wind: 1.2, sun: 0.3, ambient: 0.5, wetLens: 0.4, frost: 0, groundFog: 0.1 },
  heavyRain: { rain: 1, snow: 0, dust: 0, fog: 0.001, lightning: 0.3, skyDark: 0.7, wind: 1.8, sun: 0.18, ambient: 0.45, wetLens: 0.65, frost: 0, groundFog: 0.12 },
  storm: { rain: 1, snow: 0, dust: 0, fog: 0.0015, lightning: 0.8, skyDark: 0.85, wind: 2.5, sun: 0.1, ambient: 0.35, wetLens: 0.8, frost: 0, groundFog: 0.1 },
  lightSnow: { rain: 0, snow: 0.3, dust: 0, fog: 0.0003, lightning: 0, skyDark: 0.15, wind: 0.6, sun: 0.7, ambient: 0.6, wetLens: 0, frost: 0.2, groundFog: 0.1 },
  snow: { rain: 0, snow: 0.7, dust: 0, fog: 0.0006, lightning: 0, skyDark: 0.3, wind: 1, sun: 0.45, ambient: 0.65, wetLens: 0, frost: 0.45, groundFog: 0.15 },
  blizzard: { rain: 0, snow: 1, dust: 0, fog: 0.0025, lightning: 0, skyDark: 0.6, wind: 3, sun: 0.22, ambient: 0.6, wetLens: 0, frost: 0.85, groundFog: 0.2 },
  fog: { rain: 0, snow: 0, dust: 0, fog: 0.003, lightning: 0, skyDark: 0.25, wind: 0.2, sun: 0.35, ambient: 0.7, wetLens: 0.1, frost: 0.1, groundFog: 1 },
  sandstorm: { rain: 0, snow: 0, dust: 1, fog: 0.002, lightning: 0.1, skyDark: 0.5, wind: 3, sun: 0.5, ambient: 0.65, wetLens: 0, frost: 0, groundFog: 0.2 },
  aurora: { rain: 0, snow: 0, dust: 0, fog: 0.0001, lightning: 0, skyDark: 0, wind: 0.3, sun: 0.12, ambient: 0.3, wetLens: 0, frost: 0.05, groundFog: 0 }
}

const BLEND_SECONDS = 2.5
const BLEND_RATE = 1 / BLEND_SECONDS

export type SkyPaletteId = 'clear' | 'alpine' | 'golden' | 'storm'

/**
 * The only four skies that exist. Every stop is a blue/slate or a pale peach
 * horizon; no stop lands on green, olive or magenta, and a stop is only ever
 * mixed with the same stop of another palette, so the stops themselves keep
 * warm and cool separated by the mid band.
 */
export const SKY_PALETTES: Record<SkyPaletteId, { zenith: number; mid: number; horizon: number }> = {
  clear: { zenith: 0x1d4ed8, mid: 0x60a5fa, horizon: 0xdbeafe },
  alpine: { zenith: 0x2563eb, mid: 0x7dd3fc, horizon: 0xe0f2fe },
  golden: { zenith: 0x3b5998, mid: 0x93c5fd, horizon: 0xfed7aa },
  storm: { zenith: 0x334155, mid: 0x475569, horizon: 0x94a3b8 }
}

const BIOME_SKY: Record<BiomeId, SkyPaletteId> = {
  archipelago: 'clear',
  inlets: 'alpine',
  alpine: 'alpine',
  stormspires: 'storm',
  aurora: 'storm'
}

export function biomeSky(id: BiomeId): SkyPaletteId {
  return BIOME_SKY[id]
}

/**
 * Weather -> palette. Warm palettes are never reachable from a weather state;
 * only the explicit `golden` modifier warms a horizon. Sandstorm goes to the
 * alpine blues on purpose: an amber sky was the olive blend's other half.
 */
const WEATHER_SKY: Record<WeatherStateId, SkyPaletteId> = {
  clear: 'clear',
  cloudy: 'alpine',
  drizzle: 'alpine',
  fog: 'storm',
  rain: 'storm',
  heavyRain: 'storm',
  storm: 'storm',
  blizzard: 'storm',
  snow: 'storm',
  lightSnow: 'storm',
  sandstorm: 'alpine',
  aurora: 'storm'
}

const GOLDEN = SKY_PALETTES.golden
const GOLDEN_STOPS = [new Color(GOLDEN.zenith), new Color(GOLDEN.mid), new Color(GOLDEN.horizon)] as const

/**
 * Smoothly blends the twelve weather profiles. Callers push a target state;
 * the machine damps every parameter towards it and exposes the live profile.
 *
 * Colours are not damped per channel as free values: the live sky is a mix of
 * two authored palettes (the outgoing and incoming state's), stop for stop.
 */
export class WeatherStateMachine {
  params: WeatherParams
  private target: Profile
  private current: Profile
  private targetId: WeatherStateId = 'clear'
  private biome: SkyPaletteId = 'clear'

  /** Live blended palette stops, in the renderer's working (linear) space. */
  private readonly sky = [new Color(), new Color(), new Color()] as const
  /** The incoming state's palette stops. */
  private readonly skyTarget = [new Color(), new Color(), new Color()] as const
  /** Golden-hour / lightness output, so the live mix stays gold-free. */
  private readonly out = [new Color(), new Color(), new Color()] as const
  private readonly fogColor = new Color()

  constructor(initial: WeatherStateId = 'clear') {
    this.target = PROFILES[initial]
    this.current = { ...PROFILES[initial] }
    const palette = SKY_PALETTES[paletteFor(initial, this.biome)]
    this.sky[0].setHex(palette.zenith)
    this.sky[1].setHex(palette.mid)
    this.sky[2].setHex(palette.horizon)
    this.refreshColors(0, 0)
    this.params = this.compose(0)
  }

  get stateId(): WeatherStateId {
    return this.targetId
  }

  setState(id: WeatherStateId): void {
    if (id === this.targetId) return
    this.targetId = id
    this.target = PROFILES[id]
  }

  /**
   * @param extraFog     biome haze added on top of the weather haze
   * @param golden       0..1 push towards the golden palette's stops
   * @param biomePalette the biome's own sky, used while the weather is clear
   */
  update(dt: number, extraFog = 0, golden = 0, biomePalette?: SkyPaletteId): void {
    for (const key of Object.keys(this.current) as Array<keyof Profile>) {
      this.current[key] = MathUtils.damp(this.current[key], this.target[key], BLEND_RATE, dt)
    }
    this.biome = biomePalette ?? this.biome
    this.refreshColors(1 - Math.exp(-dt * BLEND_RATE), golden)
    this.params = this.compose(extraFog)
  }

  /**
   * Damp the live palette towards the incoming state's, then apply the golden
   * modifier and the uniform `skyDark` lightness, stop for stop. Only
   * same-index stops meet, so zenith never mixes into horizon.
   */
  private refreshColors(blend: number, golden: number): void {
    const palette = SKY_PALETTES[paletteFor(this.targetId, this.biome)]
    this.skyTarget[0].setHex(palette.zenith)
    this.skyTarget[1].setHex(palette.mid)
    this.skyTarget[2].setHex(palette.horizon)

    const gold = MathUtils.clamp(golden, 0, 1)
    const darken = 1 - MathUtils.clamp(this.current.skyDark, 0, 1) * 0.35
    for (let i = 0; i < 3; i++) {
      const color = this.sky[i].lerp(this.skyTarget[i], blend)
      this.out[i].copy(color).lerp(GOLDEN_STOPS[i], gold).multiplyScalar(darken)
    }

    // Haze is the horizon pulled 34% towards the mid stop: same family, so the
    // terrain's fogged edge still dissolves into the horizon band.
    this.fogColor.copy(this.out[2]).lerp(this.out[1], 0.34)
  }

  /** Average "storminess" used to couple the cloud deck and sun. */
  get storminess(): number {
    return MathUtils.clamp(this.params.skyDarkness * 0.6 + this.params.lightning * 0.4, 0, 1)
  }

  private compose(extraFog: number): WeatherParams {
    return {
      rain: this.current.rain,
      snow: this.current.snow,
      dust: this.current.dust,
      lightning: this.current.lightning,
      skyDarkness: this.current.skyDark,
      wind: this.current.wind,
      fogDensity: this.current.fog + extraFog,
      fogColor: this.fogColor.getHex(),
      zenithColor: this.out[0].getHex(),
      midColor: this.out[1].getHex(),
      horizonColor: this.out[2].getHex(),
      sunIntensity: this.current.sun,
      ambientIntensity: this.current.ambient,
      groundFog: this.current.groundFog,
      wetLens: this.current.wetLens,
      frost: this.current.frost,
      exposure: 1
    }
  }
}

/** Weather owns the sky family; the biome only re-colours a clear sky. */
function paletteFor(id: WeatherStateId, biome: SkyPaletteId): SkyPaletteId {
  return id === 'clear' ? biome : WEATHER_SKY[id]
}

export function colorOf(hex: number): Color {
  return new Color(hex)
}
