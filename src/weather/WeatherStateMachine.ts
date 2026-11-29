import { Color, MathUtils, SRGBColorSpace } from 'three'

import type { WeatherParams, WeatherStateId } from '../types'

interface Profile {
  rain: number
  snow: number
  dust: number
  fog: number
  lightning: number
  skyDark: number
  wind: number
  zenith: number
  horizon: number
  sun: number
  ambient: number
  wetLens: number
  frost: number
  groundFog: number
}

/** Twelve states from the CK42BB parameter table, one object each. */
const PROFILES: Record<WeatherStateId, Profile> = {
  // Curated atmospheric whitelist: every sky, horizon and fog colour is either
  // a blue/slate or an amber/sand, so no weather blend can ever land on the
  // lime-green or purple bands of the hue wheel. Saturation is capped again at
  // runtime by `sanitizeAtmosphere`.
  clear: { rain: 0, snow: 0, dust: 0, fog: 0.0005, lightning: 0, skyDark: 0, wind: 0.5, zenith: 0x3b82f6, horizon: 0xdbeafe, sun: 1.5, ambient: 0.4, wetLens: 0, frost: 0, groundFog: 0 },
  cloudy: { rain: 0, snow: 0, dust: 0, fog: 0.002, lightning: 0, skyDark: 0.2, wind: 0.8, zenith: 0x64748b, horizon: 0xcbd5e1, sun: 0.8, ambient: 0.55, wetLens: 0, frost: 0, groundFog: 0.05 },
  drizzle: { rain: 0.3, snow: 0, dust: 0, fog: 0.004, lightning: 0, skyDark: 0.3, wind: 0.7, zenith: 0x6b7c90, horizon: 0xaebdcb, sun: 0.6, ambient: 0.5, wetLens: 0.15, frost: 0, groundFog: 0.3 },
  rain: { rain: 0.7, snow: 0, dust: 0, fog: 0.006, lightning: 0.1, skyDark: 0.5, wind: 1.2, zenith: 0x5a6b7d, horizon: 0x94a3b8, sun: 0.3, ambient: 0.5, wetLens: 0.4, frost: 0, groundFog: 0.1 },
  heavyRain: { rain: 1, snow: 0, dust: 0, fog: 0.01, lightning: 0.3, skyDark: 0.7, wind: 1.8, zenith: 0x475569, horizon: 0x7c8b9c, sun: 0.18, ambient: 0.45, wetLens: 0.65, frost: 0, groundFog: 0.12 },
  storm: { rain: 1, snow: 0, dust: 0, fog: 0.015, lightning: 0.8, skyDark: 0.85, wind: 2.5, zenith: 0x334155, horizon: 0x64748b, sun: 0.1, ambient: 0.35, wetLens: 0.8, frost: 0, groundFog: 0.1 },
  lightSnow: { rain: 0, snow: 0.3, dust: 0, fog: 0.003, lightning: 0, skyDark: 0.15, wind: 0.6, zenith: 0x93aec9, horizon: 0xdbe7f3, sun: 0.7, ambient: 0.6, wetLens: 0, frost: 0.2, groundFog: 0.1 },
  snow: { rain: 0, snow: 0.7, dust: 0, fog: 0.006, lightning: 0, skyDark: 0.3, wind: 1, zenith: 0x7c93ab, horizon: 0xc7d5e3, sun: 0.45, ambient: 0.65, wetLens: 0, frost: 0.45, groundFog: 0.15 },
  blizzard: { rain: 0, snow: 1, dust: 0, fog: 0.025, lightning: 0, skyDark: 0.6, wind: 3, zenith: 0x5b6b7e, horizon: 0xb6c4d2, sun: 0.22, ambient: 0.6, wetLens: 0, frost: 0.85, groundFog: 0.2 },
  fog: { rain: 0, snow: 0, dust: 0, fog: 0.03, lightning: 0, skyDark: 0.25, wind: 0.2, zenith: 0x94a3b8, horizon: 0xcbd5e1, sun: 0.35, ambient: 0.7, wetLens: 0.1, frost: 0.1, groundFog: 1 },
  sandstorm: { rain: 0, snow: 0, dust: 1, fog: 0.02, lightning: 0.1, skyDark: 0.5, wind: 3, zenith: 0xd6b88d, horizon: 0xe7d5b8, sun: 0.5, ambient: 0.65, wetLens: 0, frost: 0, groundFog: 0.2 },
  aurora: { rain: 0, snow: 0, dust: 0, fog: 0.001, lightning: 0, skyDark: 0, wind: 0.3, zenith: 0x0b1a2e, horizon: 0x1e3a55, sun: 0.12, ambient: 0.3, wetLens: 0, frost: 0.05, groundFog: 0 }
}

const BLEND_SECONDS = 2.5

/**
 * Smoothly blends the twelve weather profiles. Callers push a target state;
 * the machine damps every parameter towards it and exposes the live profile.
 */
export class WeatherStateMachine {
  params: WeatherParams
  private target: Profile
  private current: Profile
  private targetId: WeatherStateId = 'clear'

  constructor(initial: WeatherStateId = 'clear') {
    this.target = PROFILES[initial]
    this.current = { ...PROFILES[initial] }
    this.params = toParams(this.current)
  }

  get stateId(): WeatherStateId {
    return this.targetId
  }

  setState(id: WeatherStateId): void {
    if (id === this.targetId) return
    this.targetId = id
    this.target = PROFILES[id]
  }

  /** Biome hook: adds its base haze on top of the weather haze. */
  update(dt: number, extraFog = 0): void {
    const rate = 1 / BLEND_SECONDS
    for (const key of Object.keys(this.current) as Array<keyof Profile>) {
      this.current[key] = MathUtils.damp(this.current[key], this.target[key], rate, dt)
    }
    this.params = toParams(this.current, extraFog)
  }

  /** Average "storminess" used to couple the cloud deck and sun. */
  get storminess(): number {
    return MathUtils.clamp(this.params.skyDarkness * 0.6 + this.params.lightning * 0.4, 0, 1)
  }
}

/**
 * Hard hue guard. Even if a blend, a biome or a typo pushes a colour towards a
 * forbidden band, the value that reaches the sky dome, the hemisphere light
 * and the fog is clamped back onto the blue <-> amber arc with a sane
 * saturation. Green (66..194 deg) and purple/magenta (250..360 deg) are
 * unreachable by construction.
 *
 * All conversions stay in sRGB so the hex round-trips: `setHex` and `getHex`
 * both default to sRGB, exactly like the `setHex` calls on the receiving side.
 */
const sanitizeScratch = new Color()
const sanitizeHsl = { h: 0, s: 0, l: 0 }

const blendA = new Color()
const blendB = new Color()

/** sRGB-space mix of two packed colours, returned packed. */
function blendHex(a: number, b: number, t: number): number {
  return blendA.setHex(a).lerp(blendB.setHex(b), t).getHex()
}

function sanitize(hex: number): number {
  const color = sanitizeScratch.setHex(hex)
  color.getHSL(sanitizeHsl, SRGBColorSpace)
  const { h, s, l } = sanitizeHsl
  if (s <= 0.06) return hex
  const deg = h * 360
  let hue = deg
  if (deg > 65 && deg < 195) hue = deg < 130 ? 65 : 195
  else if (deg >= 250) hue = 250
  // Curated colours survive untouched; anything clamped lands on a muted
  // boundary tint rather than a neon one.
  const saturation = hue === deg ? s : Math.min(0.55, s)
  color.setHSL(hue / 360, saturation, l, SRGBColorSpace)
  return color.getHex()
}

function toParams(profile: Profile, extraFog = 0): WeatherParams {
  return {
    rain: profile.rain,
    snow: profile.snow,
    dust: profile.dust,
    lightning: profile.lightning,
    skyDarkness: profile.skyDark,
    wind: profile.wind,
    fogDensity: profile.fog + extraFog,
    // Haze leans on the zenith by a third: pure horizon colour washes every
    // distant ridge to white, while a bluer haze keeps aerial depth readable.
    fogColor: blendHex(sanitize(profile.horizon), sanitize(profile.zenith), 0.34),
    zenithColor: sanitize(profile.zenith),
    horizonColor: sanitize(profile.horizon),
    sunIntensity: profile.sun,
    ambientIntensity: profile.ambient,
    groundFog: profile.groundFog,
    wetLens: profile.wetLens,
    frost: profile.frost,
    exposure: 1
  }
}

export function colorOf(hex: number): Color {
  return new Color(hex)
}
