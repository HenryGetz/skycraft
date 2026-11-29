import { Vector3 } from 'three'

import type { WeatherParams } from '../types'
import { CORRIDOR, type BalloonController } from './BalloonController'
import type { Obstacle, ObstacleCloudPool, ObstacleKind } from './ObstacleCloudPool'

const LANES = [-0.72, 0, 0.72]
/** Wave spacing in metres; gets tighter as the run speeds up. */
const BASE_WAVE = 340
const MIN_WAVE = 180
const SPAWN_Z = -760
const DESPAWN_Z = 60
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
  private nextWaveAt = 240
  private weather: WeatherParams | null = null
  private readonly balloonPoint = new Vector3()

  constructor(
    private readonly pool: ObstacleCloudPool,
    private readonly controller: BalloonController,
    private readonly hooks: WaveHooks
  ) {}

  update(dt: number, weather: WeatherParams): void {
    const state = this.controller.state
    this.weather = weather
    if (state.paused) return

    for (const entry of this.pool.active) {
      entry.cloud.position.z += state.speed * dt
      entry.position.copy(entry.cloud.position)
      if (entry.cloud.position.z > DESPAWN_Z) {
        this.pool.release(entry)
        continue
      }
      this.checkHit(entry)
    }

    if (state.distance >= this.nextWaveAt) {
      this.spawnWave(weather)
      const spacing = Math.max(MIN_WAVE, BASE_WAVE - state.distance * 0.006)
      this.nextWaveAt = state.distance + spacing
    }
  }

  reset(): void {
    this.pool.clear()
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
        this.pool.spawn('cumulonimbus', x + side * tower.radius * 2.2, y + (Math.random() - 0.4) * 40, spawnZ + 60 + Math.random() * 90, weather, 1.12)
        this.pool.spawn('cumulonimbus', x - side * tower.radius * 1.7, y + (Math.random() - 0.5) * 55, spawnZ + 130 + Math.random() * 90, weather, 1.08)
      }
    }
    // Occasionally block the middle band of the open lane too, leaving the
    // player a vertical choice instead of a pure lateral one.
    if (Math.random() < 0.35) {
      const band = BANDS[Math.floor(Math.random() * BANDS.length)]
      const y = clampAltitude(this.controller.state.altitude + band)
      this.pool.spawn('thermal', LANES[openLane] * CORRIDOR, y, SPAWN_Z + 80, weather)
    }
  }

  private checkHit(entry: Obstacle): void {
    const state = this.controller.state
    this.balloonPoint.set(state.lateral, state.altitude, 0)
    const distance = this.balloonPoint.distanceTo(entry.position)
    if (entry.hit) return
    if (distance < entry.radius * 2.6 && distance > entry.radius) {
      this.hooks.onNearMiss(entry.kind)
    }
    if (distance > entry.radius) return
    entry.hit = true
    this.hooks.onHit(entry.kind)
    if (entry.kind === 'cumulonimbus') {
      // Pass through the volume: no push-out, no velocity reflection, no hop.
      // The entry itself is the trigger; release it so one cloud fires once.
      this.controller.enterCloud()
      if (Math.random() < 0.75) this.hooks.flash()
      this.pool.release(entry)
      return
    }
    if (entry.kind === 'thermal') {
      this.controller.applyBoost()
      this.controller.repair()
    }
    if (entry.kind === 'stratus') this.controller.applyFrost()
    if (entry.kind === 'shear') {
      this.controller.applyWindPush((Math.random() < 0.5 ? -1 : 1) * (22 + (this.weather?.wind ?? 1) * 6))
    }
    this.pool.release(entry)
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
