/** Hazard hand-off between the cloud field (producer) and the runner (consumer). */
import type { CloudKind } from '../state/runStore'

export interface Obstacle {
  /** Lateral offset from the corridor centre, metres. */
  x: number
  /** Altitude of the hazard core, metres. */
  z: number
  /** Metres ahead of the balloon (negative once passed). */
  forward: number
  /** Collision radius, metres. */
  radius: number
  kind: CloudKind
}

type Provider = () => readonly Obstacle[]

let provider: Provider | null = null

export function setObstacleProvider(next: Provider | null): void {
  provider = next
}

/** Hazards currently near the balloon. Returns an empty list until mounted. */
export function getObstacles(): readonly Obstacle[] {
  return provider == null ? [] : provider()
}
