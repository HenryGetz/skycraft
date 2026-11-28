import { CORRIDOR_HALF_WIDTH } from './corridor'
import { setObstacleProvider, type Obstacle } from './obstacles'
import { run, type CloudKind } from '../state/runStore'

export interface CloudCluster {
  id: number
  kind: CloudKind
  /** Absolute along-track position, metres. */
  track: number
  x: number
  z: number
  radius: number
  variant: number
  alive: boolean
}

const POOL_SIZE = 64
const AHEAD = 1500
const BEHIND = -260

const KIND_MIX: readonly CloudKind[] = [
  'cumulus',
  'cumulus',
  'cumulus',
  'cumulus',
  'cumulus',
  'stratocumulus',
  'stratocumulus',
  'stratus',
  'cirrus',
  'cumulonimbus'
]

const Z_RANGE: Record<CloudKind, readonly [number, number]> = {
  cumulus: [540, 660],
  stratus: [800, 890],
  stratocumulus: [1040, 1140],
  cirrus: [1560, 1700],
  cumulonimbus: [420, 1240]
}

const RADIUS: Record<CloudKind, readonly [number, number]> = {
  cumulus: [34, 62],
  stratus: [60, 92],
  stratocumulus: [44, 72],
  cirrus: [34, 50],
  cumulonimbus: [58, 88]
}

function hash(value: number): number {
  const n = Math.sin(value * 127.1 + 311.7) * 43758.5453
  return n - Math.floor(n)
}

export const clouds: CloudCluster[] = []

for (let id = 0; id < POOL_SIZE; id += 1) {
  clouds.push({
    id,
    kind: 'cumulus',
    track: -1e6,
    x: 0,
    z: 600,
    radius: 30,
    variant: 0,
    alive: false
  })
}

let spawnSeed = 0
let nextTrack = 120

function spawn(cluster: CloudCluster, distance: number): void {
  spawnSeed += 1
  const seed = spawnSeed
  const r1 = hash(seed)
  const r2 = hash(seed + 17)
  const r3 = hash(seed + 43)
  const r4 = hash(seed + 91)
  const kind = KIND_MIX[Math.floor(r1 * KIND_MIX.length)]
  const [zFrom, zTo] = Z_RANGE[kind]
  const [rFrom, rTo] = RADIUS[kind]
  cluster.kind = kind
  cluster.track = nextTrack
  nextTrack += 118 + r2 * 96
  cluster.x = (r3 * 2 - 1) * CORRIDOR_HALF_WIDTH * 1.08
  if (kind === 'cumulonimbus' && Math.abs(cluster.x) < 26) {
    cluster.x = Math.sign(cluster.x || 1) * 26
  }
  cluster.z = zFrom + r4 * (zTo - zFrom)
  cluster.radius = rFrom + hash(seed + 7) * (rTo - rFrom)
  cluster.variant = Math.floor(hash(seed + 131) * 997)
  cluster.alive = true
  if (cluster.track < distance) {
    cluster.track = distance + 400 + r2 * 300
  }
}

export function resetClouds(distance = 0): void {
  spawnSeed = 0
  nextTrack = distance + 160
  for (const cluster of clouds) {
    cluster.alive = false
    cluster.track = -1e6
  }
  updateClouds(distance)
}

export function updateClouds(distance: number): void {
  for (const cluster of clouds) {
    if (cluster.alive && cluster.track - distance < BEHIND) {
      cluster.alive = false
    }
  }
  while (nextTrack - distance < AHEAD) {
    const free = clouds.find(cluster => !cluster.alive)
    if (free == null) break
    spawn(free, distance)
  }
}

const obstacles: Obstacle[] = []

function refreshObstacles(): readonly Obstacle[] {
  let count = 0
  for (const cluster of clouds) {
    if (!cluster.alive) continue
    const forward = cluster.track - run.distance
    if (forward < -60 || forward > 900) continue
    const hazard =
      cluster.kind === 'cumulonimbus' ||
      (cluster.kind === 'cumulus' && cluster.variant % 3 === 0)
    if (!hazard) continue
    const entry = obstacles[count] ?? {
      x: 0,
      z: 0,
      forward: 0,
      radius: 0,
      kind: 'cumulus' as CloudKind
    }
    entry.x = cluster.x
    entry.z = cluster.z
    entry.forward = forward
    entry.radius = cluster.kind === 'cumulonimbus' ? 56 : 30
    entry.kind = cluster.kind
    obstacles[count] = entry
    count += 1
  }
  obstacles.length = count
  return obstacles
}

setObstacleProvider(refreshObstacles)
