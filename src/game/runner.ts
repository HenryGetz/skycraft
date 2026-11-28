import {
  ALT_MAX,
  ALT_MIN,
  CORRIDOR_HALF_WIDTH,
  bandOf
} from './corridor'
import { notifyRun, run, startRun } from '../state/runStore'
import type { Held, PointerState } from './controls'
import { groundHeight } from './terrain'

/** Lowest the basket may fly above the ridge under it. */
const GROUND_MARGIN = 55
/** Lateral response: how fast the balloon chases the finger, per second. */
const FOLLOW = 7.5
/** Full-up drag asks for this climb rate, metres per second. */
const CLIMB_RATE = 16
/** Full-down drag asks for this sink rate, metres per second. */
const SINK_RATE = 22
/** Buoyancy inertia: how slowly the vertical speed answers the burner. */
const VERTICAL_INERTIA = 0.55
const KEY_LATERAL_SPEED = 1.5
const BASE_SPEED = 34
const TOP_SPEED = 118
const SPEED_DISTANCE = 4200

const state = {
  lateral: 0,
  lateralTarget: 0,
  altitude: 620,
  climb: 0,
  hover: 0,
  notifyAt: 0
}

function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt))
}

export function stepRunner(dt: number, held: Held, pointer: PointerState): void {
  if (run.paused) return
  if (run.phase === 'ready') startRun()

  if (state.hover === 0 && run.distance === 0) {
    state.hover = 1
  }

  if (pointer.active) {
    state.lateralTarget = Math.min(1, Math.max(-1, pointer.x))
  }

  if (held.left) state.lateralTarget = Math.max(-1, state.lateralTarget - KEY_LATERAL_SPEED * dt)
  if (held.right) state.lateralTarget = Math.min(1, state.lateralTarget + KEY_LATERAL_SPEED * dt)

  // Burner and vent control a climb *rate*; the envelope answers it slowly.
  let rate = 0
  if (pointer.active) rate = -pointer.y * (pointer.y < 0 ? CLIMB_RATE : SINK_RATE)
  if (held.up) rate += CLIMB_RATE
  if (held.down) rate -= SINK_RATE
  state.climb += (rate - state.climb) * (1 - Math.exp(-VERTICAL_INERTIA * 3 * dt))

  state.lateral = approach(state.lateral, state.lateralTarget, FOLLOW, dt)
  state.altitude = Math.min(ALT_MAX, Math.max(ALT_MIN, state.altitude + state.climb * dt))

  const x = state.lateral * CORRIDOR_HALF_WIDTH
  // Never sink into a ridge: the flight follows the ground clearance instead.
  const ground = groundHeight(x, 0, run.distance)
  if (state.altitude < ground + GROUND_MARGIN) {
    state.altitude = ground + GROUND_MARGIN
    state.climb = Math.max(0, state.climb)
  }

  run.speed = BASE_SPEED + (TOP_SPEED - BASE_SPEED) * (1 - Math.exp(-run.distance / SPEED_DISTANCE))
  run.distance += run.speed * dt
  run.lateral = state.lateral
  run.altitude = state.altitude
  run.band = bandOf(run.altitude)
  run.hazard = null

  if (run.distance > run.best) {
    const previous = run.best
    run.best = Math.round(run.distance)
    if (Math.floor(run.best / 100) !== Math.floor(previous / 100)) {
      try {
        window.localStorage.setItem('skycraft.best', String(run.best))
      } catch {
        // storage can be unavailable in private mode
      }
    }
  }

  const now = performance.now()
  if (now - state.notifyAt > 66) {
    state.notifyAt = now
    notifyRun()
  }
}
