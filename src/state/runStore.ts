/** Single source of truth for the endless-runner loop. */
import { useSyncExternalStore } from 'react'

export type RunPhase = 'ready' | 'running' | 'crashed'

export type CloudKind =
  | 'cumulus'
  | 'stratus'
  | 'stratocumulus'
  | 'cirrus'
  | 'cumulonimbus'

export type Quality = 'low' | 'mid' | 'high'

export interface RunSnapshot {
  phase: RunPhase
  /** Metres flown in this run. */
  distance: number
  /** Personal best distance, persisted in localStorage. */
  best: number
  /** Current forward speed, metres per second. */
  speed: number
  /** Balloon altitude, metres above the ground datum. */
  altitude: number
  /** Lateral position in the corridor, -1 (left edge) .. 1 (right edge). */
  lateral: number
  /** Band the balloon currently flies in. */
  band: 'low' | 'mid' | 'high'
  /** Name of the next major hazard ahead, or null. */
  hazard: string | null
  /** Set when phase === 'crashed'. */
  crash: { kind: CloudKind; reason: string } | null
  paused: boolean
  muted: boolean
  quality: Quality
  /** Number of steering gestures so far, used by the onboarding hints. */
  swipes: number
}

const BEST_KEY = 'skycraft.best'

function readBest(): number {
  try {
    return Number(window.localStorage.getItem(BEST_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

export const run: RunSnapshot = {
  phase: 'ready',
  distance: 0,
  best: readBest(),
  speed: 0,
  altitude: 620,
  lateral: 0,
  band: 'low',
  hazard: null,
  crash: null,
  paused: false,
  muted: false,
  quality: 'mid',
  swipes: 0
}

type Listener = () => void
const listeners = new Set<Listener>()

let revision = 0

/** Bump on every mutation so useSyncExternalStore sees a new snapshot. */
export function getRunRevision(): number {
  return revision
}

export function notifyRun(): void {
  revision += 1
  for (const listener of listeners) {
    listener()
  }
}

export const runStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  getSnapshot(): RunSnapshot {
    return run
  }
}

export function startRun(): void {
  run.phase = 'running'
  run.distance = 0
  run.speed = 32
  run.altitude = 620
  run.lateral = 0
  run.band = 'low'
  run.hazard = null
  run.crash = null
  run.paused = false
  run.swipes = 0
  notifyRun()
}

export function crashRun(kind: CloudKind, reason: string): void {
  if (run.phase !== 'running') {
    return
  }
  run.phase = 'crashed'
  run.crash = { kind, reason }
  run.speed = 0
  if (run.distance > run.best) {
    run.best = Math.round(run.distance)
    try {
      window.localStorage.setItem(BEST_KEY, String(run.best))
    } catch {
      // storage can be unavailable in private mode
    }
  }
  notifyRun()
}

export function setPaused(paused: boolean): void {
  run.paused = paused
  notifyRun()
}

export function setQuality(quality: Quality): void {
  run.quality = quality
  notifyRun()
}

export function toggleMuted(): void {
  run.muted = !run.muted
  notifyRun()
}

/** React binding: re-renders on every notifyRun() call. */
export function useRun(): RunSnapshot {
  useSyncExternalStore(runStore.subscribe, getRunRevision, getRunRevision)
  return run
}
