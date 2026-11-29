import { MathUtils } from 'three'

import type { FlightState, WeatherParams } from '../types'
import { Controls } from './Controls'

/** Corridor half-width in metres (full lateral travel is twice this). */
export const CORRIDOR = 34
export const ALTITUDE_MIN = 70
export const ALTITUDE_MAX = 1120
/**
 * Hard terrain floor in metres. The envelope bottom sits 6.6 m below the
 * basket origin, so 7 m keeps the whole balloon clear of the ground.
 */
export const TERRAIN_CLEARANCE = 7

/** Metres of clean flying that repairs a torn envelope. */
export const RECOVERY_DISTANCE = 500
/** Clearance band that counts as skimming the surface, metres. */
export const SKIM_BAND = 9
/** Seconds of continuous skim needed for the 3x step. */
const MULTIPLIER_STEP = 2.4
/** Seconds of i-frames after a hit. */
const INVULNERABLE_SECONDS = 1.5

/** Altitude band thresholds, metres. */
export const BAND_MID_AT = 380
export const BAND_HIGH_AT = 760

export type AltitudeBand = 'low' | 'mid' | 'high'
export type SkimSurface = 'water' | 'snow' | 'ground'
/** Healthy envelope, or torn and smoking until 500 m of clean air repairs it. */
export type BalloonCondition = 'healthy' | 'damaged'

/** Forward-speed multipliers per shear band. */
export const BAND_TAILWIND: Record<AltitudeBand, number> = { low: 0.94, mid: 1, high: 1.18 }
/** Crosswind amplitude per band, m/s of lateral push. */
const BAND_CROSSWIND: Record<AltitudeBand, number> = { low: 0.6, mid: 2.4, high: 5.6 }

/** Vertical swipes drive the climb axis 1.75x harder than the raw thumb. */
const VERTICAL_SENSITIVITY = 1.75

const LATERAL_ACCEL = 26
const LATERAL_DAMPING = 5.2
const LATERAL_MAX = 42
const KEY_LATERAL = 0.9
const CLIMB_RATE = 15
const SINK_RATE = 21
const BURNER_SPOOL = 1.35
const BURNER_COOL = 0.55
const CLIMB_INERTIA = 1.5

/** Handling penalties while the envelope is torn. */
const DAMAGED_ACCEL = 0.72
const DAMAGED_CLIMB = 0.75
/** Ice: build-up per second in the high band, melt per second lower down. */
const ICE_GAIN = 0.055
const ICE_MELT = 0.22
/** Extra climb loss from a fully iced envelope, m/s. */
const ICE_WEIGHT = 6

export interface ControllerHooks {
  sampleGround(x: number, worldZ: number): number
  worldZ(): number
  onBurner(): void
  /** Shoreline height of the shared world template, metres. */
  seaLevel?: () => number
  /** Fired when the envelope finishes its 500 m recovery. */
  onRecover?: () => void
  /** Fired on any impact (bounce or wipeout) so the game can shake/flash. */
  onImpact?: (fatal: boolean) => void
}

/** Shared flight state plus the controller-owned envelope condition. */
export interface BalloonState extends FlightState {
  /** 'damaged' while points are missing: smoke and heavier handling. */
  condition: BalloonCondition
  /** Metres flown since the last damage, 0..RECOVERY_DISTANCE. */
  recovery: number
  /** Ice on the envelope, 0..1. */
  ice: number
  /** Smoothed skim engagement, 0..1. */
  skim: number
  /** Active score multiplier: 1, 2 or 3. */
  multiplier: number
  /** Remaining i-frame time, seconds. */
  invulnerable: number
  /** True once the envelope popped. */
  crashed: boolean
}

/**
 * Buoyant balloon flight model. Lateral motion is a spring-damper driven by the
 * accumulated drag; vertical motion is a climb-rate target driven by burner
 * heat (up) or venting (down), with the terrain as a hard floor.
 *
 * Damage is a three-point envelope: every hit costs a point, tears the fabric
 * (smoke, heavier handling) and grants 1.5 s of i-frames; 500 m of clean flying
 * or a thermal cloud patches one point back. Cumulonimbus are pass-through
 * trigger volumes: entering one tears the envelope and shakes the rig, but
 * never pushes the balloon or reverses its velocity. Terrain contact takes
 * every point still on the envelope, so it only spares an already-invulnerable
 * balloon.
 */
export class BalloonController {
  readonly state: BalloonState

  private lateralVelocity = 0
  private vent = 0
  private shake = 0
  private time = 0
  private skimTime = 0
  private climbedByGust = 0
  private bouncedAt = -Infinity

  constructor(
    private readonly controls: Controls,
    private readonly hooks: ControllerHooks,
    best: number,
    tier: FlightState['tier']
  ) {
    this.state = {
      distance: 0,
      speed: 30,
      altitude: 420,
      lateral: 0,
      climb: 0,
      burner: 0,
      paused: false,
      muted: false,
      best,
      tier,
      biome: 'archipelago',
      weather: 'clear',
      frostDebuff: 0,
      boost: 0,
      condition: 'healthy',
      recovery: 0,
      ice: 0,
      skim: 0,
      multiplier: 1,
      invulnerable: 0,
      crashed: false
    }
  }

  reset(): void {
    this.state.distance = 0
    this.state.speed = 30
    this.state.altitude = 500
    this.state.lateral = 0
    this.state.climb = 0
    this.state.burner = 0
    this.state.boost = 0
    this.state.frostDebuff = 0
    this.state.condition = 'healthy'
    this.state.recovery = 0
    this.state.ice = 0
    this.state.skim = 0
    this.state.multiplier = 1
    this.state.invulnerable = 0
    this.state.crashed = false
    this.lateralVelocity = 0
    this.shake = 0
    this.vent = 0
    this.skimTime = 0
    this.bouncedAt = -Infinity
    this.controls.reset()
  }

  get turbulence(): number {
    return this.shake
  }

  /** Current altitude band: drives tailwind, crosswind and icing. */
  get band(): AltitudeBand {
    if (this.state.altitude >= BAND_HIGH_AT) return 'high'
    if (this.state.altitude >= BAND_MID_AT) return 'mid'
    return 'low'
  }

  /** Metres between the basket floor and the terrain. */
  get clearance(): number {
    return this.state.altitude - this.terrainFloor()
  }

  update(dt: number, weather: WeatherParams, speedTarget: number): void {
    const state = this.state
    this.time += dt
    if (state.paused) return

    const damaged = state.condition === 'damaged'
    const held = this.controls.state.held
    if (held.left) this.controls.state.x = clamp(this.controls.state.x - KEY_LATERAL * dt)
    if (held.right) this.controls.state.x = clamp(this.controls.state.x + KEY_LATERAL * dt)

    // --- lateral: spring-damper towards the thumb's trim -----------------
    const frost = state.frostDebuff > 0 ? 0.45 : 1
    const accel = LATERAL_ACCEL * frost * (damaged ? DAMAGED_ACCEL : 1)
    const damping = (damaged ? LATERAL_DAMPING * 1.25 : LATERAL_DAMPING) / frost
    const trimX = this.controls.state.x * CORRIDOR
    const windPush = (weather.wind - 1) * 9
    // Shear bands carry a slow crosswind: high air shoves hardest.
    const crosswind = Math.sin(this.time * (this.band === 'high' ? 0.37 : 0.23)) * BAND_CROSSWIND[this.band]
    const desired = (trimX - state.lateral) * accel + windPush + crosswind
    this.lateralVelocity += (desired - this.lateralVelocity * damping) * dt
    this.lateralVelocity = clamp(this.lateralVelocity, -LATERAL_MAX, LATERAL_MAX)
    state.lateral = clamp(state.lateral + this.lateralVelocity * dt, -CORRIDOR, CORRIDOR)
    if (Math.abs(state.lateral) >= CORRIDOR) this.lateralVelocity = 0

    // --- vertical: burner heat and venting -------------------------------
    // The swipe axis is amplified here, at the source of the climb target, so
    // the burner/vent damping curves stay exactly as they were.
    const gestureUp = Math.max(0, this.controls.state.y) * VERTICAL_SENSITIVITY
    const gestureDown = Math.max(0, -this.controls.state.y) * VERTICAL_SENSITIVITY
    const keyboardUp = held.up ? 1 : 0
    const keyboardDown = held.down ? 1 : 0
    const heatTarget = Math.min(1, Math.max(gestureUp, keyboardUp))
    const ventTarget = Math.min(1, Math.max(gestureDown, keyboardDown))

    const spool = heatTarget > state.burner ? BURNER_SPOOL : BURNER_COOL
    state.burner = MathUtils.damp(state.burner, heatTarget, spool * 3.2, dt)
    this.vent = MathUtils.damp(this.vent, ventTarget, 6, dt)
    if (state.burner > 0.35 && Math.random() < dt * 2) this.hooks.onBurner()

    const thermal = state.boost > 0 ? 6 : 0
    const climbTarget =
      state.burner * CLIMB_RATE * (damaged ? DAMAGED_CLIMB : 1) -
      this.vent * SINK_RATE +
      thermal -
      state.ice * ICE_WEIGHT -
      (state.frostDebuff > 0 ? 2.5 : 0)
    state.climb = MathUtils.damp(state.climb, climbTarget, CLIMB_INERTIA, dt)
    // Storm gusts ride on top of the climb rate and decay on their own, so they
    // buffet the balloon without ever becoming a second steering axis.
    state.altitude += (state.climb + this.climbedByGust) * dt

    // --- terrain: hard floor and a heavy impact ---------------------------
    const floor = this.terrainFloor()
    if (state.altitude <= floor) {
      state.altitude = floor
      if (state.invulnerable <= 0 && this.time - this.bouncedAt > 0.2) {
        this.bouncedAt = this.time
        if (damaged) {
          this.pop()
        } else {
          // Mario-Kart bounce: kick upward, shed speed, tear the envelope.
          state.altitude = floor + 5
          state.climb = Math.max(state.climb, 13)
          state.speed *= 0.7
          state.condition = 'damaged'
          state.recovery = 0
          state.invulnerable = 1
          this.shake = Math.max(this.shake, 1.6)
          this.hooks.onImpact?.(false)
        }
      }
    }
    if (state.altitude > ALTITUDE_MAX) {
      state.altitude = ALTITUDE_MAX
      state.climb = Math.min(0, state.climb)
    }
    state.altitude = Math.max(state.altitude, ALTITUDE_MIN)

    // --- skimming: hold the low band close to the surface ----------------
    const clearance = state.altitude - floor
    const skimming = !state.crashed && clearance <= SKIM_BAND
    if (skimming) {
      this.skimTime += dt
    } else {
      this.skimTime = 0
    }
    state.skim = MathUtils.damp(state.skim, skimming ? 1 : 0, 6, dt)
    state.multiplier = !skimming ? 1 : this.skimTime >= MULTIPLIER_STEP ? 3 : 2

    // --- icing: high band in a cold sky, melts on the way down -----------
    const cold = state.biome === 'alpine' || state.biome === 'stormspires' || state.biome === 'aurora' || weather.snow > 0.25
    if (this.band === 'high' && cold) {
      state.ice = Math.min(1, state.ice + dt * ICE_GAIN)
    } else {
      state.ice = Math.max(0, state.ice - dt * ICE_MELT * (this.band === 'low' ? 1.6 : 1))
    }

    // --- forward speed: band tailwind, skim draft, damage drag -----------
    const draft = 1 + state.skim * 0.22
    const drag = damaged ? 0.92 : 1
    state.speed = MathUtils.damp(state.speed, speedTarget * BAND_TAILWIND[this.band] * draft * drag, 0.8, dt)
    const travelled = state.speed * dt
    state.distance += travelled

    // --- recovery: 500 m of clean air patches the envelope ---------------
    if (state.condition === 'damaged') {
      state.recovery += travelled
      if (state.recovery >= RECOVERY_DISTANCE) {
        state.condition = 'healthy'
        state.recovery = RECOVERY_DISTANCE
        this.hooks.onRecover?.()
      }
    }

    // --- timers -----------------------------------------------------------
    state.frostDebuff = Math.max(0, state.frostDebuff - dt)
    state.boost = Math.max(0, state.boost - dt)
    state.invulnerable = Math.max(0, state.invulnerable - dt)
    this.climbedByGust = MathUtils.damp(this.climbedByGust, 0, 3.2, dt)
    this.shake = MathUtils.damp(this.shake, weather.lightning * 0.6 + weather.wind * 0.12, 2, dt)
  }

  /** Thermal cumulus pickup: lift plus a short speed surge. */
  applyBoost(): void {
    this.state.boost = 3.5
    this.state.climb = Math.max(this.state.climb, 9)
    this.state.speed += 12
  }

  /** Freezing stratus: heavy, sluggish flight for a few seconds. */
  applyFrost(): void {
    this.state.frostDebuff = 4
    this.state.climb = Math.min(this.state.climb, -1.5)
  }

  /** Current lateral speed, m/s: drives bank without touching heading. */
  get lateralSpeed(): number {
    return this.lateralVelocity
  }

  /**
   * Storm buffeting. Choppy air, not an impact: random lateral and vertical
   * velocity that decays through the normal dampers, plus a shake floor. Only
   * ever called while the balloon is inside a cumulonimbus.
   */
  buffet(strength: number, dt: number): void {
    if (this.state.crashed) return
    const amount = Math.min(1, Math.max(0, strength))
    this.lateralVelocity += (Math.random() - 0.5) * amount * 68 * dt
    this.climbedByGust += (Math.random() - 0.5) * amount * 44 * dt
    this.shake = Math.max(this.shake, 0.45 + amount * 1.5)
  }

  /** Wind shear cell: a lateral shove damped out over a second. */
  applyWindPush(push: number): void {
    this.lateralVelocity += push
  }

  /**
   * Cumulonimbus core hit or a lightning strike. Clouds are vapour, never
   * walls: the balloon keeps its position, speed and climb. The first hit tears
   * the envelope (smoke, heavy handling for 500 m); the second pops it.
   */
  enterCloud(): void {
    const state = this.state
    if (state.crashed) return
    // The wobble is independent of i-frames: a cloud is felt every entry even
    // when the envelope itself is still immune.
    this.shake = Math.max(this.shake, 2.1)
    if (state.invulnerable > 0) return
    if (state.condition === 'damaged') {
      this.pop()
      return
    }
    state.condition = 'damaged'
    state.recovery = 0
    state.invulnerable = INVULNERABLE_SECONDS
    this.hooks.onImpact?.(false)
  }

  /** A patched envelope is healthy again (thermal pickups). */
  repair(): void {
    if (this.state.crashed) return
    this.state.condition = 'healthy'
    this.state.recovery = RECOVERY_DISTANCE
  }

  /** Surface the basket is skimming, for the trail colour. */
  get skimSurface(): SkimSurface {
    const ground = this.state.altitude - this.clearance
    const sea = this.hooks.seaLevel?.() ?? 0
    if (ground <= sea + 2) return 'water'
    const cold = this.state.biome === 'alpine' || this.state.biome === 'stormspires' || this.state.biome === 'aurora'
    if (cold && ground > 420) return 'snow'
    return 'ground'
  }

  /** World-space floor the basket may not sink below, terrain + clearance. */
  private terrainFloor(): number {
    return this.hooks.sampleGround(this.state.lateral, this.hooks.worldZ()) + TERRAIN_CLEARANCE
  }

  private pop(): void {
    this.state.crashed = true
    this.shake = Math.max(this.shake, 2.2)
    this.hooks.onImpact?.(true)
  }
}

function clamp(value: number, min = -1, max = 1): number {
  return Math.min(max, Math.max(min, value))
}
