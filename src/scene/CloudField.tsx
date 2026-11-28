import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Object3D,
  Vector3
} from 'three'

import { clouds, resetClouds, updateClouds } from '../game/clouds'
import { run } from '../state/runStore'
import type { CloudKind } from '../state/runStore'

const CAPACITY = 1600
const PUFFS: Record<CloudKind, number> = {
  cumulus: 28,
  stratus: 12,
  stratocumulus: 18,
  cirrus: 10,
  cumulonimbus: 30
}

interface PuffSeed {
  dx: number
  dy: number
  dz: number
  scale: number
  tint: number
}

function hash(value: number): number {
  const n = Math.sin(value * 91.7 + 47.3) * 43758.5453
  return n - Math.floor(n)
}

/** Precomputed puff layout per kind so no randomness runs in useFrame. */
function buildLayout(): Record<CloudKind, PuffSeed[]> {
  const kinds: CloudKind[] = [
    'cumulus',
    'stratus',
    'stratocumulus',
    'cirrus',
    'cumulonimbus'
  ]
  const layout = {} as Record<CloudKind, PuffSeed[]>
  for (const kind of kinds) {
    const count = PUFFS[kind]
    const seeds: PuffSeed[] = []
    for (let i = 0; i < count; i += 1) {
      const a = hash(i * 13.1 + kind.length * 3.7)
      const b = hash(i * 7.7 + 11.3)
      const c = hash(i * 3.3 + 5.9)
      const angle = a * Math.PI * 2
      const spread = kind === 'cumulonimbus' ? 0.55 : 1
      seeds.push({
        dx: Math.cos(angle) * b * 0.95 * spread,
        dy: Math.sin(angle) * b * 0.22,
        dz:
          kind === 'stratus'
            ? (c - 0.5) * 0.12
            : kind === 'cumulonimbus'
              ? (i / count) * 1.5 - 0.35 + (c - 0.5) * 0.2
              : (c - 0.5) * 0.62 * spread,
        scale: 0.26 + hash(i * 5.1 + 2.3) * 0.26,
        tint: 0.5 + hash(i * 9.7 + 4.1) * 0.5
      })
    }
    layout[kind] = seeds
  }
  return layout
}

export function CloudField() {
  const meshRef = useRef<InstancedMesh>(null)
  const layout = useMemo(buildLayout, [])
  const scratch = useMemo(
    () => ({ matrix: new Matrix4(), object: new Object3D(), position: new Vector3() }),
    []
  )
  const colors = useMemo(
    () => ({
      top: new Color('#ffffff'),
      mid: new Color('#f2f7fd'),
      low: new Color('#b6c8da'),
      storm: new Color('#8d9dae')
    }),
    []
  )

  useEffect(() => {
    resetClouds(0)
    const mesh = meshRef.current
    if (mesh != null) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    }
  }, [])

  useFrame(() => {
    const mesh = meshRef.current
    if (mesh == null) return
    updateClouds(run.distance)

    const { matrix, object, position } = scratch
    let index = 0

    for (const cluster of clouds) {
      if (!cluster.alive) continue
      const forward = cluster.track - run.distance
      if (forward < -160 || forward > 1500) continue
      const seeds = layout[cluster.kind]
      const storm = cluster.kind === 'cumulonimbus'
      for (let i = 0; i < seeds.length; i += 1) {
        if (index >= CAPACITY) break
        const seed = seeds[i]
        const scale = cluster.radius * seed.scale
        position.set(
          cluster.x + seed.dx * cluster.radius,
          forward + seed.dy * cluster.radius,
          cluster.z + seed.dz * cluster.radius
        )
        object.position.copy(position)
        object.scale.setScalar(scale)
        object.rotation.set(0, seed.tint * 6.28, 0)
        object.updateMatrix()
        matrix.copy(object.matrix)
        mesh.setMatrixAt(index, matrix)

        const base = storm ? colors.storm : colors.mid
        const tinted = seed.dz > 0.15 ? colors.top : seed.dz < -0.2 ? colors.low : base
        mesh.setColorAt(index, tinted)
        index += 1
      }
    }

    mesh.count = index
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor != null) mesh.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, CAPACITY]}
      frustumCulled={false}
    >
      <icosahedronGeometry args={[1, 2]} />
      <meshLambertMaterial vertexColors={false} />
    </instancedMesh>
  )
}

const SEA_ANCHORS = 64
const SEA_PUFFS = 14
const SEA_CAPACITY = SEA_ANCHORS * SEA_PUFFS
const SEA_SPAN = 7600

/** Non-gameplay cloud deck far below the flight corridor: gives the eye a floor. */
export function CloudSea() {
  const meshRef = useRef<InstancedMesh>(null)
  const scratch = useMemo(
    () => ({ matrix: new Matrix4(), object: new Object3D(), position: new Vector3() }),
    []
  )
  const color = useMemo(() => new Color('#cfdcec'), [])
  const offsets = useMemo(() => {
    const list: { dx: number; dy: number; scale: number }[] = []
    for (let i = 0; i < SEA_PUFFS; i += 1) {
      const a = hash(i * 19.3 + 3.1) * Math.PI * 2
      const r = hash(i * 4.7 + 8.9)
      list.push({
        dx: Math.cos(a) * r,
        dy: Math.sin(a) * r * 0.5,
        scale: 0.34 + hash(i * 11.1) * 0.36
      })
    }
    return list
  }, [])

  useFrame(() => {
    const mesh = meshRef.current
    if (mesh == null) return
    const { matrix, object, position } = scratch
    let index = 0
    for (let anchor = 0; anchor < SEA_ANCHORS; anchor += 1) {
      const track = ((anchor * 400 - run.distance) % SEA_SPAN + SEA_SPAN) % SEA_SPAN - 700
      if (track > 1600) continue
      const ax = (hash(anchor * 7.3 + 1.7) * 2 - 1) * 2400
      const az = 320 + hash(anchor * 3.9 + 6.1) * 220
      const radius = 260 + hash(anchor * 5.3) * 320
      for (let i = 0; i < SEA_PUFFS; i += 1) {
        const offset = offsets[i]
        position.set(
          ax + offset.dx * radius,
          track + offset.dy * radius,
          az + offset.dy * radius * 0.4
        )
        object.position.copy(position)
        object.scale.setScalar(radius * offset.scale)
        object.updateMatrix()
        matrix.copy(object.matrix)
        mesh.setMatrixAt(index, matrix)
        mesh.setColorAt(index, color)
        index += 1
      }
    }
    mesh.count = index
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor != null) mesh.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, SEA_CAPACITY]}
      frustumCulled={false}
    >
      <icosahedronGeometry args={[1, 2]} />
      <meshLambertMaterial />
    </instancedMesh>
  )
}
