/** Shared corridor geometry for the runner: player bounds and cloud bands. */

export const CORRIDOR_HALF_WIDTH = 46
export const ALT_MIN = 220
export const ALT_MAX = 1400
/** Everything in front of the balloon is drawn up to this far. */
export const SPAWN_AHEAD = 1400

export type BandId = 'low' | 'mid' | 'high'

export interface Band {
  id: BandId
  from: number
  to: number
}

export const BANDS: readonly Band[] = [
  { id: 'low', from: 220, to: 900 },
  { id: 'mid', from: 900, to: 1400 },
  { id: 'high', from: 1400, to: 1400 }
]

export function bandOf(altitude: number): BandId {
  if (altitude < BANDS[1].from) return 'low'
  if (altitude < BANDS[2].from) return 'mid'
  return 'high'
}

/** Centre of the sampler band a cloud sits in. */
export function bandCenter(id: BandId): number {
  const band = BANDS.find(entry => entry.id === id) ?? BANDS[0]
  return (band.from + band.to) / 2
}

export function clampAltitude(altitude: number): number {
  return Math.min(ALT_MAX, Math.max(ALT_MIN, altitude))
}

export function clampLateral(lateral: number): number {
  return Math.min(1, Math.max(-1, lateral))
}
