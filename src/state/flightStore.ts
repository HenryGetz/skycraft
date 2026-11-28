import { useSyncExternalStore } from 'react'

import type { FlightSnapshot } from '../types'

const INITIAL: FlightSnapshot = {
  altitudeM: 430,
  altitudeFt: 1411,
  speedMps: 0,
  headingDeg: 0,
  inCloud: 0,
  storm: 0,
  windMps: 0,
  fps: 0,
  flashKey: 0,
  lightning: 0
}

let snapshot = INITIAL
const listeners = new Set<() => void>()

export const flightStore = {
  set(next: FlightSnapshot): void {
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  getSnapshot(): FlightSnapshot {
    return snapshot
  }
}

export function useFlightSnapshot(): FlightSnapshot {
  return useSyncExternalStore(
    flightStore.subscribe,
    flightStore.getSnapshot,
    flightStore.getSnapshot
  )
}
