import {
  ALT_MAX,
  ALT_MIN,
  CORRIDOR_HALF_WIDTH,
  bandOf
} from './corridor'
import { getObstacles } from './obstacles'
import {
  crashRun,
  notifyRun,
  run,
  startRun,
  type CloudKind
} from '../state/runStore'
import type { Held, Intent } from './controls'

const LATERAL_STEP = 0.5
const ALTITUDE_STEP = 240
const SWIPE = 0.34

const state = {
  lateral: 0,
  lateralTarget: 0,
  altitude: 620,
  altitudeTarget: 620,
  hover: 0,
  notifyAt: 0
}

const HAZARD_LABEL: Record<CloudKind, string> = {
  cumulus: 'Cumulus wall',
  stratus: 'Stratus shelf',
  stratocumulus: 'Cumulus street',
  cirrus: 'Cirrus veil',
  cumulonimbus: 'Storm front'
}

export function resetRunner(): void {
  state.lateral = 0
  state.lateralTarget = 0
  state.altitude = 620
  state.altitudeTarget = 620
  state.notifyAt = 0
}

function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt))
}

export function stepRunner(dt: number, held: Held, intents: Intent[]): void {
  if (run.paused) return

  if (run.phase === 'ready' && intents.length > 0) {
    startRun()
  }
  if (run.phase === 'crashed') {
    if (intents.length > 0) startRun()
    return
  }

  if (run.phase === 'ready') {
    state.hover += dt
    run.altitude = 620 + Math.sin(state.hover * 0.7) * 3
    run.lateral = Math.sin(state.hover * 0.35) * 0.18
    run.speed = 0
    return
  }

  for (const intent of intents) {
    run.swipes += 1
    switch (intent) {
      case 'left':
        state.lateralTarget = Math.max(-1, state.lateralTarget - LATERAL_STEP)
        break
      case 'right':
        state.lateralTarget = Math.min(1, state.lateralTarget + LATERAL_STEP)
        break
      case 'up':
        state.altitudeTarget = Math.min(ALT_MAX, state.altitudeTarget + ALTITUDE_STEP)
        break
      case 'down':
        state.altitudeTarget = Math.max(ALT_MIN, state.altitudeTarget - ALTITUDE_STEP)
        break
    }
  }

  if (held.left) state.lateralTarget = Math.max(-1, state.lateralTarget - SWIPE * dt)
  if (held.right) state.lateralTarget = Math.min(1, state.lateralTarget + SWIPE * dt)
  if (held.up) state.altitudeTarget = Math.min(ALT_MAX, state.altitudeTarget + 320 * dt)
  if (held.down) state.altitudeTarget = Math.max(ALT_MIN, state.altitudeTarget - 320 * dt)

  state.lateral = approach(state.lateral, state.lateralTarget, 5.2, dt)
  state.altitude = approach(state.altitude, state.altitudeTarget, 3.4, dt)

  run.speed = 32 + 42 * (1 - Math.exp(-run.distance / 5000))
  run.distance += run.speed * dt
  run.lateral = state.lateral
  run.altitude = state.altitude
  run.band = bandOf(run.altitude)

  const x = state.lateral * CORRIDOR_HALF_WIDTH
  let nearest: CloudKind | null = null
  let nearestForward = 700

  for (const obstacle of getObstacles()) {
    const forward = obstacle.forward
    if (forward > -30 && forward < nearestForward) {
      nearestForward = forward
      nearest = obstacle.kind
    }
    if (Math.abs(forward) > 34) continue
    const dx = obstacle.x - x
    const dz = obstacle.z - state.altitude
    const reach = obstacle.radius + 6
    if (dx * dx + dz * dz > reach * reach) continue
    crashRun(obstacle.kind, `Hit a ${obstacle.kind} at ${Math.round(run.distance)} m`)
    return
  }

  run.hazard = nearest == null ? null : HAZARD_LABEL[nearest]

  const now = performance.now()
  if (now - state.notifyAt > 66) {
    state.notifyAt = now
    notifyRun()
  }
}
