import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type Camera
} from 'three'

import type { GraphicsTier } from '../types'

/**
 * Silhouette bird flocks drifting across the corridor.
 *
 * Each flock is one InstancedMesh of two-triangle chevrons. The birds are
 * world-placed around a moving flock anchor; depth is measured from the camera
 * every frame so a flock that falls behind is recycled ahead of it. No lighting
 * is needed (unlit dark material), and the only per-frame work is recomposing
 * at most 27 instance matrices.
 */

/** Band the flocks occupy ahead of the camera, metres. */
const BAND_NEAR = 100
const BAND_FAR = 400
/** Lateral limit for the flock anchor, metres. */
const LATERAL_LIMIT = 180
/** Extra depth used when recycling, metres. */
const WRAP_SPREAD = 60
/** Scale fade band at the near/far edges, metres. */
const FADE_BAND = 30
const TAU = Math.PI * 2
const BIRD_SEED = 0x51ed270b

const LAYOUT: Record<GraphicsTier, { flocks: number; birds: number }> = {
  high: { flocks: 3, birds: 9 },
  medium: { flocks: 2, birds: 8 }
}

interface Flock {
  mesh: InstancedMesh
  count: number
  x: number
  y: number
  z: number
  vx: number
  vz: number
  altOffset: number
  bobPhase: number
  bobSpeed: number
  /** First update snaps the flock into the camera-relative band. */
  placed: boolean
  /**
   * Six floats per bird: x/y/z offset from the anchor, flap phase, flap speed,
   * base scale. Fixed for the flock's lifetime.
   */
  offsets: Float32Array
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Two mirrored wing triangles: a chevron with the leading tip at -Z, swept-back
 * wingtips at ±X and a little dihedral so the shape reads from below too.
 */
function createBirdGeometry(): BufferGeometry {
  const geometry = new BufferGeometry()
  const positions = new Float32Array([
    0, 0, -0.55,
    -1, 0.14, 0.32,
    0, 0, 0.06,

    0, 0, -0.55,
    0, 0, 0.06,
    1, 0.14, 0.32
  ])
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.computeBoundingSphere()
  return geometry
}

export class Birds {
  readonly group = new Group()

  private readonly geometry: BufferGeometry
  private readonly material: MeshBasicMaterial
  private readonly flocks: Flock[] = []
  private readonly random: () => number

  private readonly matrix = new Matrix4()
  private readonly quaternion = new Quaternion()
  private readonly euler = new Euler()
  private readonly position = new Vector3()
  private readonly scale = new Vector3()
  private disposed = false

  constructor(tier: GraphicsTier) {
    this.geometry = createBirdGeometry()
    this.material = new MeshBasicMaterial({ color: 0x111418, side: DoubleSide })

    const layout = LAYOUT[tier]
    this.random = mulberry32(BIRD_SEED ^ ((tier === 'high' ? 1 : 2) * 0x9e3779b1))

    for (let index = 0; index < layout.flocks; index += 1) {
      const birds = Math.max(5, layout.birds - (index % 3))
      const random = mulberry32((BIRD_SEED + (index + 1) * 0x9e3779b1) >>> 0)
      const mesh = new InstancedMesh(this.geometry, this.material, birds)
      mesh.name = `birds-flock-${index}`
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)

      const offsets = new Float32Array(birds * 6)
      for (let bird = 0; bird < birds; bird += 1) {
        const base = bird * 6
        offsets[base] = (random() * 2 - 1) * 15
        offsets[base + 1] = (random() * 2 - 1) * 4.5
        offsets[base + 2] = (random() * 2 - 1) * 9
        offsets[base + 3] = random() * TAU
        offsets[base + 4] = 4.5 + random() * 3.5
        offsets[base + 5] = 1.55 + random() * 1.05
      }

      const flock: Flock = {
        mesh,
        count: birds,
        x: (random() * 2 - 1) * LATERAL_LIMIT * 0.8,
        y: 320 + (random() * 2 - 1) * 50,
        z: -140 - random() * 220,
        vx: (random() < 0.5 ? -1 : 1) * (3 + random() * 5),
        vz: -(2 + random() * 8),
        altOffset: (random() * 2 - 1) * 60,
        bobPhase: random() * TAU,
        bobSpeed: 0.15 + random() * 0.2,
        placed: false,
        offsets
      }

      this.writeFlock(flock, 1, 0)
      this.flocks.push(flock)
      this.group.add(mesh)
    }

    this.group.name = 'birds'
  }

  update(dt: number, elapsed: number, camera: Camera, _worldZ: number): void {
    const cameraZ = camera.position.z
    const cameraY = camera.position.y

    for (let index = 0; index < this.flocks.length; index += 1) {
      const flock = this.flocks[index]

      flock.x += flock.vx * dt
      if (flock.x > LATERAL_LIMIT) {
        flock.x = LATERAL_LIMIT
        flock.vx = -Math.abs(flock.vx)
      } else if (flock.x < -LATERAL_LIMIT) {
        flock.x = -LATERAL_LIMIT
        flock.vx = Math.abs(flock.vx)
      }

      const targetY =
        cameraY + flock.altOffset + Math.sin(elapsed * flock.bobSpeed + flock.bobPhase) * 10

      if (!flock.placed) {
        flock.placed = true
        flock.y = targetY
        flock.z =
          cameraZ - BAND_NEAR - this.random() * (BAND_FAR - BAND_NEAR - WRAP_SPREAD)
      } else {
        flock.y += (targetY - flock.y) * Math.min(1, dt * 0.8)
      }

      flock.z += flock.vz * dt
      let depth = cameraZ - flock.z
      if (depth < BAND_NEAR) {
        flock.z = cameraZ - BAND_FAR - this.random() * WRAP_SPREAD
        flock.y = targetY
        depth = cameraZ - flock.z
      } else if (depth > BAND_FAR + WRAP_SPREAD) {
        flock.z = cameraZ - BAND_NEAR - this.random() * WRAP_SPREAD
        depth = cameraZ - flock.z
      }

      const nearFade = Math.min(1, Math.max(0, (depth - BAND_NEAR) / FADE_BAND))
      const farFade = Math.min(1, Math.max(0, (BAND_FAR + WRAP_SPREAD - depth) / FADE_BAND))
      this.writeFlock(flock, Math.min(nearFade, farFade), elapsed)
    }
  }

  /** Recomposes every bird of one flock; no allocations. */
  private writeFlock(flock: Flock, fade: number, elapsed: number): void {
    const yaw = Math.atan2(-flock.vx, -flock.vz)
    this.euler.set(0, yaw, 0)
    this.quaternion.setFromEuler(this.euler)

    const offsets = flock.offsets
    for (let bird = 0; bird < flock.count; bird += 1) {
      const base = bird * 6
      const phase = offsets[base + 3] + elapsed * offsets[base + 4]
      const scale = offsets[base + 5] * fade
      const flap = 0.78 + 0.3 * Math.sin(phase)

      this.position.set(
        flock.x + offsets[base] + Math.sin(elapsed * 0.6 + phase) * 1.5,
        flock.y + offsets[base + 1] + Math.sin(phase * 0.5) * 0.8,
        flock.z + offsets[base + 2]
      )
      this.scale.set(scale, scale, scale * flap)
      this.matrix.compose(this.position, this.quaternion, this.scale)
      flock.mesh.setMatrixAt(bird, this.matrix)
    }

    flock.mesh.instanceMatrix.needsUpdate = true
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const flock of this.flocks) {
      this.group.remove(flock.mesh)
      flock.mesh.dispose()
    }
    this.flocks.length = 0
    this.geometry.dispose()
    this.material.dispose()
  }
}
