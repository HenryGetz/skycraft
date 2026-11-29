import type { WeatherParams } from '../types'
import { CORRIDOR, type BalloonController } from './BalloonController'
import type { Obstacle, ObstacleCloudPool, ObstacleKind } from './ObstacleCloudPool'

const LANES = [-0.72, 0, 0.72]
/** Wave spacing in metres; gets tighter as the run speeds up. */
const BASE_WAVE = 340
const MIN_WAVE = 180
const SPAWN_Z = -760
// The chase camera sits 95 m behind the balloon, so a bank is only recycled
// once it is cleanly behind the lens: flying through never pops a cloud.
const DESPAWN_Z = 150
const BANDS = [-150, 0, 150]

export interface WaveHooks {
  onHit(kind: ObstacleKind): void
  onNearMiss(kind: ObstacleKind): void
  flash(): void
}

/**
 * 3x3 corridor waves. Every wave keeps one lane clear so a path always exists,
 * and collisions use shrunk analytic spheres.
 */
export class WaveSpawner {
  /** How deep the balloon is inside a bank this frame, 0..1, for the mist wash. */
  readonly interior = { depth: 0, storm: false }

  private nextWaveAt = 240
  private weather: WeatherParams | null = null
  private prefilled = false

  constructor(
    private readonly pool: ObstacleCloudPool,
    private readonly controller: BalloonController,
    private readonly hooks: WaveHooks
  ) {}

  update(dt: number, weather: WeatherParams): void {
    const state = this.controller.state
    this.weather = weather
    this.interior.depth = 0
    this.interior.storm = false
    if (state.paused) return

    for (const entry of this.pool.active) {
      entry.cloud.position.z += state.speed * dt
      entry.position.copy(entry.cloud.position)
      if (entry.cloud.position.z > DESPAWN_Z) {
        this.pool.release(entry)
        continue
      }
      this.track(entry, dt)
    }

    if (!this.prefilled) {
      this.prefilled = true
      // Opening sky: three staggered banks downrange so the first frame already
      // has weather in it instead of an empty corridor.
      for (let i = 0; i < 3; i += 1) {
        const lane = LANES[i % LANES.length]
        this.pool.spawn(
          i === 2 ? 'stratus' : 'thermal',
          lane * CORRIDOR,
          clampAltitude(state.altitude + (i - 1) * 120),
          SPAWN_Z - i * 240,
          weather,
          1 + i * 0.12
        )
      }
    }

    if (state.distance >= this.nextWaveAt) {
      this.spawnWave(weather)
      const spacing = Math.max(MIN_WAVE, BASE_WAVE - state.distance * 0.006)
      this.nextWaveAt = state.distance + spacing
    }
  }

  reset(): void {
    this.pool.clear()
    this.prefilled = false
    this.interior.depth = 0
    this.interior.storm = false
    this.nextWaveAt = this.controller.state.distance + 240
  }

  private spawnWave(weather: WeatherParams): void {
    const openLane = Math.floor(Math.random() * LANES.length)
    const stormBias = weather.lightning > 0.3
    for (let lane = 0; lane < LANES.length; lane += 1) {
      if (lane === openLane) continue
      const band = BANDS[Math.floor(Math.random() * BANDS.length)]
      const kind = pickKind(stormBias, weather)
      const x = LANES[lane] * CORRIDOR
      const y = clampAltitude(this.controller.state.altitude + band)
      const spawnZ = SPAWN_Z + Math.random() * 120
      const tower = this.pool.spawn(kind, x, y, spawnZ, weather, stormBias ? 1.18 : 1)
      // A storm is a wall, not a row of solo clouds: stack two companions onto
      // a third of the storm towers so the corridor narrows into real weather.
      if (tower !== null && kind === 'cumulonimbus' && stormBias && Math.random() < 0.34) {
        const side = Math.random() < 0.5 ? -1 : 1
        // Overlapping half-widths, so the companions read as one wall instead of
        // three separate towers.
        const spacing = tower.halfExtent.x * 0.85
        this.pool.spawn('cumulonimbus', x + side * spacing, y + (Math.random() - 0.4) * 40, spawnZ + 60 + Math.random() * 90, weather, 1.12)
        this.pool.spawn('cumulonimbus', x - side * spacing * 0.9, y + (Math.random() - 0.5) * 55, spawnZ + 130 + Math.random() * 90, weather, 1.08)
      }
    }
    // Keep the far field populated. Without this the only banks that exist are
    // the ones inside the last 900 m, so the sky past the fog line is empty and
    // the world reads as a corridor rather than as weather over a valley.
    if (Math.random() < 0.85) {
      const lane = LANES[Math.floor(Math.random() * LANES.length)]
      const band = BANDS[Math.floor(Math.random() * BANDS.length)]
      const kind = pickKind(false, weather)
      const far = SPAWN_Z - 600 - Math.random() * 900
      const backKind: ObstacleKind = kind === 'cumulonimbus' ? 'thermal' : kind
      this.pool.spawn(
        backKind,
        lane * CORRIDOR * (0.7 + Math.random() * 0.6),
        clampAltitude(this.controller.state.altitude + band * 2.2),
        far,
        weather,
        1 + Math.random() * 0.3
      )
    }
    // Occasionally block the middle band of the open lane too, leaving the
    // player a vertical choice instead of a pure lateral one.
    if (Math.random() < 0.35) {
      const band = BANDS[Math.floor(Math.random() * BANDS.length)]
      const y = clampAltitude(this.controller.state.altitude + band)
      this.pool.spawn('thermal', LANES[openLane] * CORRIDOR, y, SPAWN_Z + 80, weather)
    }
  }

  /**
   * Pass-through cloud physics.
   *
   * The balloon is a point in a soft ellipsoid: there is no push-out, no
   * velocity reversal and no despawn, so a bank is something you fly *through*.
   * The shell reports penetration for the mist wash, the core is the only place
   * that can cost an envelope point, and every per-cloud effect is one-shot.
   */
  private track(entry: Obstacle, dt: number): void {
    const state = this.controller.state
    const dx = (state.lateral - entry.position.x) / entry.halfExtent.x
    const dy = (state.altitude - entry.position.y) / entry.halfExtent.y
    const dz = -entry.position.z / entry.halfExtent.z
    const norm = Math.sqrt(dx * dx + dy * dy + dz * dz)

    const inside = norm < 1
    entry.inside = inside
    entry.depth = inside ? Math.min(1, 1 - norm) : 0

    if (inside) {
      if (entry.depth > this.interior.depth) this.interior.depth = entry.depth
      if (entry.kind === 'cumulonimbus') this.interior.storm = true
    } else if (!entry.near && norm < 1.9) {
      entry.near = true
      this.hooks.onNearMiss(entry.kind)
    }

    if (!entry.used && norm < 0.95) {
      entry.used = true
      this.hooks.onHit(entry.kind)
      if (entry.kind === 'thermal') {
        this.controller.applyBoost()
        this.controller.repair()
      } else if (entry.kind === 'stratus') {
        this.controller.applyFrost()
      } else if (entry.kind === 'shear') {
        this.controller.applyWindPush((Math.random() < 0.5 ? -1 : 1) * (22 + (this.weather?.wind ?? 1) * 6))
      }
    }

    if (entry.kind !== 'cumulonimbus') return

    // Choppy storm air: strongest in the middle of the tower, still felt in the
    // wispy shell around it, and never positional.
    if (inside) this.controller.buffet(entry.depth, dt)
    else if (norm < 1.3) this.controller.buffet((1.3 - norm) * 1.2, dt)

    if (!entry.damaged && norm < entry.core) {
      entry.damaged = true
      this.hooks.onHit('cumulonimbus')
      this.controller.enterCloud()
      if (Math.random() < 0.75) this.hooks.flash()
    }
  }
}

function pickKind(stormBias: boolean, weather: WeatherParams): ObstacleKind {
  const roll = Math.random()
  if (weather.dust > 0.3) {
    if (roll < 0.4) return 'shear'
    if (roll < 0.7) return 'stratus'
    return 'thermal'
  }
  if (weather.snow > 0.2) {
    if (roll < 0.45) return 'stratus'
    if (roll < 0.7) return 'shear'
    return 'thermal'
  }
  if (stormBias) {
    if (roll < 0.55) return 'cumulonimbus'
    if (roll < 0.8) return 'shear'
    return 'thermal'
  }
  if (roll < 0.3) return 'cumulonimbus'
  if (roll < 0.55) return 'thermal'
  if (roll < 0.8) return 'stratus'
  return 'shear'
}

function clampAltitude(value: number): number {
  return Math.min(1080, Math.max(90, value))
}
