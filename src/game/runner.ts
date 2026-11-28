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
/** Drag response: how fast the balloon chases the finger, per second. */
const FOLLOW = 9
const KEY_LATERAL_SPEED = 1.5
const KEY_ALTITUDE_SPEED = 640
const BASE_SPEED = 34
const TOP_SPEED = 118
const SPEED_DISTANCE = 4200

const state = {
  lateral: 0,
  lateralTarget: 0,
  altitude: 620,
  altitudeTarget: 620,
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
    state.lateralTarget = pointer.x
    // Screen down (positive y) descends; map the drag onto the altitude band.
    const alt = ALT_MIN + (ALT_MAX - ALT_MIN) * (0.72 - pointer.y * 0.5)
    state.altitudeTarget = Math.min(ALT_MAX, Math.max(ALT_MIN, alt))
  }

  if (held.left) state.lateralTarget = Math.max(-1, state.lateralTarget - KEY_LATERAL_SPEED * dt)
  if (held.right) state.lateralTarget = Math.min(1, state.lateralTarget + KEY_LATERAL_SPEED * dt)
  if (held.up) state.altitudeTarget = Math.min(ALT_MAX, state.altitudeTarget + KEY_ALTITUDE_SPEED * dt)
  if (held.down) state.altitudeTarget = Math.max(ALT_MIN, state.altitudeTarget - KEY_ALTITUDE_SPEED * dt)

  state.lateral = approach(state.lateral, state.lateralTarget, FOLLOW, dt)
  state.altitude = approach(state.altitude, state.altitudeTarget, FOLLOW * 0.8, dt)

  const x = state.lateral * CORRIDOR_HALF_WIDTH
  // Never sink into a ridge: the flight follows the ground clearance instead.
  const ground = groundHeight(x, 0, run.distance)
  state.altitude = Math.max(state.altitude, ground + GROUND_MARGIN)
  state.altitudeTarget = Math.max(state.altitudeTarget, ground + GROUND_MARGIN)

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
