import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector2,
  Vector3,
  type Camera,
  type Material,
  type WebGLProgramParametersWithUniforms
} from 'three'

import type { GraphicsTier } from '../types'
import { CURVATURE, CURVATURE_FLAT, SEA_LEVEL, reliefAt, terrainHeight, terrainNormalY } from './TerrainField'

/**
 * Forest and boulders for the whole visible world, glued to the shared height
 * field.
 *
 * Placement is a deterministic world-grid ring: rows stream in behind a cursor
 * as the camera advances, and every candidate costs three height evaluations
 * (one for the ground, two for the slope) with no per-frame rescan. Slots are
 * recycled when a row leaves the band. Three instanced meshes total — pines,
 * broadleaf trees, boulders — and a vertex-shader curvature patch keeps them on
 * the curved ground all the way to the horizon.
 */

/** Half-width of the scatter band, metres. */
const BAND_HALF_WIDTH = 900
/** Depth of the band ahead of the camera, metres. */
const BAND_FAR = 900
/** Rows kept behind the camera, metres. */
const BAND_BACK = 200
/** Cells examined per update; the hard CPU ceiling. */
const CANDIDATE_BUDGET = 128
/** A tree needs this much height above the shoreline, metres. */
const DRY_MARGIN = 5
/** Minimum upward normal for a tree; steeper is cliff. */
const TREE_SLOPE = 0.75
/**
 * Forests are groves, not a uniform sprinkle: a third of the eligible cells
 * hold up to four trees each, the rest stay meadow. Same instance budget,
 * but the canopy now reads as woodland with clearings instead of lonely
 * spaced-out plants on a lawn.
 */
const GROVE_CHANCE = 0.22
const GROVE_TREES = 3
const SCATTER_CHANCE = 0.24
/** Pine geometry height before per-instance scale, metres. */
const PINE_HEIGHT = 14
/** Broadleaf geometry height before per-instance scale, metres. */
const BROADLEAF_HEIGHT = 9
/** Boulder geometry width before per-instance scale, metres. */
const BOULDER_WIDTH = 2
const TAU = Math.PI * 2

interface TierBudget {
  pines: number
  broadleaf: number
  boulders: number
  cell: number
}

const TIER_BUDGET: Record<GraphicsTier, TierBudget> = {
  high: { pines: 1400, broadleaf: 160, boulders: 90, cell: 30 },
  medium: { pines: 800, broadleaf: 90, boulders: 60, cell: 44 }
}

interface Pool {
  mesh: InstancedMesh
  material: MeshLambertMaterial
  /** Instance slots held by the current row. */
  capacity: number
  /** Slots granted to each ring row. */
  perRow: number
  /** Height range of the instance, metres. */
  size: readonly [number, number]
  /** Base geometry height/width used to normalise the instance scale. */
  base: number
}

export class InstancedNature {
  readonly group = new Group()

  private readonly pools: Pool[]
  private readonly cellSize: number
  private readonly columns: number
  private readonly rings: number
  private readonly treeGeometry: BufferGeometry
  private readonly broadleafGeometry: BufferGeometry
  private readonly boulderGeometry: BufferGeometry
  private readonly shaders: CurvatureUniforms[] = []

  /** Absolute row index per ring slot, -1 when the slot holds no row. */
  private readonly rowIndex: Int32Array
  /** Instances held per ring slot, per pool. */
  private readonly rowCounts: Int32Array[]

  private readonly matrix = new Matrix4()
  private readonly quaternion = new Quaternion()
  private readonly euler = new Euler()
  private readonly position = new Vector3()
  private readonly scale = new Vector3()
  private readonly tint = new Color()
  private readonly focus = new Vector2()

  private nextRow = 0
  private columnCursor = 0
  private biome = ''
  private dirty = false
  private disposed = false

  constructor(tier: GraphicsTier) {
    const preset = TIER_BUDGET[tier]
    this.cellSize = preset.cell
    this.columns = Math.ceil((BAND_HALF_WIDTH * 2) / preset.cell)
    this.rings = Math.ceil((BAND_FAR + BAND_BACK) / preset.cell) + 4

    this.treeGeometry = createPineGeometry()
    this.broadleafGeometry = createBroadleafGeometry()
    this.boulderGeometry = createBoulderGeometry()

    const build = (
      name: string,
      geometry: BufferGeometry,
      capacity: number,
      size: readonly [number, number],
      base: number,
      vertexColors: boolean
    ): Pool => {
      const material = new MeshLambertMaterial({ vertexColors, flatShading: true })
      applyCurvature(material, this.focus, this.shaders)
      const mesh = new InstancedMesh(geometry, material, capacity)
      mesh.name = name
      mesh.frustumCulled = false
      mesh.count = capacity
      this.clearMesh(mesh, capacity)
      this.group.add(mesh)
      return { mesh, material, capacity, perRow: Math.max(1, Math.floor(capacity / this.rings)), size, base }
    }

    this.pools = [
      build('nature-pines', this.treeGeometry, preset.pines, [16, 26], PINE_HEIGHT, true),
      build('nature-broadleaf', this.broadleafGeometry, preset.broadleaf, [7, 12], BROADLEAF_HEIGHT, true),
      build('nature-boulders', this.boulderGeometry, preset.boulders, [1.6, 3.6], BOULDER_WIDTH, false)
    ]

    this.rowIndex = new Int32Array(this.rings).fill(-1)
    this.rowCounts = this.pools.map(() => new Int32Array(this.rings))
    this.group.name = 'instanced-nature'
  }

  /**
   * Streams a bounded slice of new terrain behind the camera. Only cells never
   * looked at before are evaluated: the cost per frame is fixed and does not
   * grow with view distance.
   */
  update(_dt: number, camera: Camera, biomeId: string): void {
    if (this.disposed) return
    this.focus.set(camera.position.x, camera.position.z)
    for (const shader of this.shaders) {
      shader.uFocus.value = this.focus
      shader.uCurvature.value = CURVATURE
      shader.uFlatRange.value = CURVATURE_FLAT
    }

    if (biomeId !== this.biome) {
      this.biome = biomeId
      this.clear()
    }

    const cell = this.cellSize
    const cameraZ = camera.position.z
    // The balloon flies toward -Z, so "ahead" is the camera's -Z side. The
    // rows used to be streamed toward +Z, which put every tree behind the
    // player: the whole visible world was bare ground.
    const aheadRow = Math.floor((cameraZ - BAND_FAR) / cell)
    const behindRow = Math.floor((cameraZ + BAND_BACK) / cell)

    // Release every held row that fell outside the band. Walking a row range
    // here is wrong: a range of `rings` rows covers every ring slot, so it
    // zeroed the canopy every frame.
    for (let ring = 0; ring < this.rings; ring += 1) {
      const held = this.rowIndex[ring]
      if (held !== -1 && (held < aheadRow || held > behindRow)) {
        this.releaseRing(ring)
        this.rowIndex[ring] = -1
      }
    }

    if (this.nextRow < aheadRow || this.nextRow > behindRow + 1) {
      this.nextRow = aheadRow
      this.columnCursor = 0
    }

    const columnBase = Math.floor((camera.position.x - BAND_HALF_WIDTH) / cell)
    let budget = CANDIDATE_BUDGET
    while (budget > 0 && this.nextRow <= behindRow) {
      const row = this.nextRow
      const ring = ((row % this.rings) + this.rings) % this.rings
      if (this.rowIndex[ring] !== row) {
        this.releaseRing(ring)
        this.rowIndex[ring] = row
      }
      budget -= this.fillRow(ring, row, columnBase, budget)
      if (this.columnCursor >= this.columns) {
        this.columnCursor = 0
        this.nextRow += 1
      }
    }

    if (this.dirty) {
      for (const pool of this.pools) {
        pool.mesh.instanceMatrix.needsUpdate = true
        if (pool.mesh.instanceColor !== null) pool.mesh.instanceColor.needsUpdate = true
      }
      this.dirty = false
    }
  }

  private fillRow(ring: number, row: number, columnBase: number, budget: number): number {
    const cell = this.cellSize
    const [pines, broadleaf, boulders] = this.pools
    let cells = 0

    while (this.columnCursor < this.columns && cells < budget) {
      const cx = columnBase + this.columnCursor
      this.columnCursor += 1
      cells += 1

      const roll = cellRandom(cx, row, 3)
      const relief = reliefAt((row + 0.5) * cell)
      const grove = cellRandom(cx, row, 7)
      // A grove cell tries up to GROVE_TREES positions inside its own square;
      // every attempt re-samples ground and slope, because a forest edge has to
      // stop exactly where the terrain does, not where the cell centre was.
      const attempts = grove < GROVE_CHANCE ? GROVE_TREES : grove < GROVE_CHANCE + SCATTER_CHANCE ? 1 : 0

      for (let attempt = 0; attempt < attempts; attempt += 1) {
        const jx = attempt === 0 ? 0 : (cellRandom(cx, row, 10 + attempt) - 0.5) * 0.34
        const jz = attempt === 0 ? 0 : (cellRandom(cx, row, 20 + attempt) - 0.5) * 0.34
        const x = (cx + 0.5 + jx) * cell
        const z = (row + 0.5 + jz) * cell
        const ground = terrainHeight(x, z)
        if (ground <= SEA_LEVEL + DRY_MARGIN) continue

        const slope = terrainNormalY(x, z)
        const treeRoll = cellRandom(cx, row, attempt === 0 ? 3 : 30 + attempt)
        const yaw = cellRandom(cx, row, attempt === 0 ? 4 : 40 + attempt) * TAU
        const sizeRoll = cellRandom(cx, row, attempt === 0 ? 5 : 50 + attempt)
        const tintRoll = cellRandom(cx, row, attempt === 0 ? 6 : 60 + attempt)

        // Pines cover the high ground and the valleys; broadleafs hug the warm
        // lowlands; boulders take the steep and barren cells.
        if (slope > TREE_SLOPE && ground < 420 * relief && treeRoll < 0.78) {
          const slot = this.takeSlot(ring, 0)
          if (slot < 0) continue
          this.place(pines, slot, x, ground, z, sizeRoll, yaw, tintRoll, pineTint)
          this.dirty = true
          continue
        }
        if (slope > 0.78 && ground < 150 && treeRoll >= 0.4 && treeRoll < 0.62) {
          const slot = this.takeSlot(ring, 1)
          if (slot < 0) continue
          this.place(broadleaf, slot, x, ground, z, sizeRoll, yaw, tintRoll, broadleafTint)
          this.dirty = true
        }
      }

      if (roll >= 0.945) {
        const x = (cx + 0.5) * cell
        const z = (row + 0.5) * cell
        const ground = terrainHeight(x, z)
        if (ground > SEA_LEVEL + DRY_MARGIN) {
          const slot = this.takeSlot(ring, 2)
          if (slot >= 0) {
            this.place(boulders, slot, x, ground, z, cellRandom(cx, row, 5), cellRandom(cx, row, 4) * TAU, cellRandom(cx, row, 6), boulderTint)
            this.dirty = true
          }
        }
      }
    }

    return cells
  }

  /** Next free slot of one pool for the row's ring slot, or -1 when full. */
  private takeSlot(ring: number, index: number): number {
    const pool = this.pools[index]
    const used = this.rowCounts[index][ring]
    if (used >= pool.perRow) return -1
    const slot = ring * pool.perRow + used
    if (slot >= pool.capacity) return -1
    this.rowCounts[index][ring] = used + 1
    return slot
  }

  private place(
    pool: Pool,
    slot: number,
    x: number,
    ground: number,
    z: number,
    sizeRoll: number,
    yaw: number,
    tintRoll: number,
    tint: (color: Color, roll: number) => void
  ): void {
    const size = pool.size[0] + (pool.size[1] - pool.size[0]) * sizeRoll
    const scale = size / pool.base
    this.position.set(x, ground - 0.4, z)
    this.euler.set(0, yaw, 0)
    this.quaternion.setFromEuler(this.euler)
    this.scale.set(scale, scale, scale)
    this.matrix.compose(this.position, this.quaternion, this.scale)
    pool.mesh.setMatrixAt(slot, this.matrix)
    tint(this.tint, tintRoll)
    pool.mesh.setColorAt(slot, this.tint)
  }

  private releaseRing(ring: number): void {
    this.matrix.makeScale(0, 0, 0)
    for (let index = 0; index < this.pools.length; index += 1) {
      const pool = this.pools[index]
      const used = this.rowCounts[index][ring]
      if (used === 0) continue
      const start = ring * pool.perRow
      for (let slot = 0; slot < used; slot += 1) pool.mesh.setMatrixAt(start + slot, this.matrix)
      this.rowCounts[index][ring] = 0
      this.dirty = true
    }
  }

  private clear(): void {
    for (let ring = 0; ring < this.rings; ring += 1) {
      this.releaseRing(ring)
      this.rowIndex[ring] = -1
    }
    this.nextRow = 0
    this.columnCursor = 0
    this.dirty = true
  }

  private clearMesh(mesh: InstancedMesh, capacity: number): void {
    this.matrix.makeScale(0, 0, 0)
    this.tint.setRGB(1, 1, 1)
    for (let index = 0; index < capacity; index += 1) {
      mesh.setMatrixAt(index, this.matrix)
      mesh.setColorAt(index, this.tint)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const pool of this.pools) {
      pool.mesh.dispose()
      pool.material.dispose()
    }
    this.treeGeometry.dispose()
    this.broadleafGeometry.dispose()
    this.boulderGeometry.dispose()
    this.group.removeFromParent()
  }
}

interface CurvatureUniforms {
  uFocus: { value: Vector2 }
  uCurvature: { value: number }
  uFlatRange: { value: number }
}

/**
 * Patches the Lambert vertex stage so instances follow the same planetary
 * curvature as the terrain and the water. One uniform pair, no extra draw.
 */
function applyCurvature(
  material: Material,
  focus: Vector2,
  shaders: CurvatureUniforms[]
): void {
  const uniforms: CurvatureUniforms = {
    uFocus: { value: focus },
    uCurvature: { value: CURVATURE },
    uFlatRange: { value: CURVATURE_FLAT }
  }
  shaders.push(uniforms)
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uFocus = uniforms.uFocus
    shader.uniforms.uCurvature = uniforms.uCurvature
    shader.uniforms.uFlatRange = uniforms.uFlatRange
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `uniform vec2 uFocus;
uniform float uCurvature;
uniform float uFlatRange;

void main() {`
      )
      .replace(
        '#include <project_vertex>',
        `vec4 worldPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  worldPosition = instanceMatrix * worldPosition;
#endif
worldPosition = modelMatrix * worldPosition;
vec2 away = worldPosition.xz - uFocus.xy;
// Same flat-zone rule as the terrain: trees never ride a bending near field.
float past = max(0.0, length(away) - uFlatRange);
worldPosition.y -= uCurvature * past * past;
vec4 mvPosition = viewMatrix * worldPosition;
gl_Position = projectionMatrix * mvPosition;`
      )
  }
}

/** Deterministic per-cell PRNG; placement runs inside `update`, no closures. */
function cellRandom(cx: number, cz: number, salt: number): number {
  let h = Math.imul(cx, 0x27d4eb2d) ^ Math.imul(cz, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

function pineTint(color: Color, roll: number): void {
  // A multiplier over the geometry's own greens: the canopy stays deep forest
  // green, with just enough spread that a grove is not one flat cutout.
  color.setRGB(0.56 + roll * 0.2, 0.64 + roll * 0.22, 0.56 + roll * 0.18)
}

function broadleafTint(color: Color, roll: number): void {
  color.setRGB(0.62 + roll * 0.22, 0.68 + roll * 0.2, 0.5 + roll * 0.18)
}

function boulderTint(color: Color, roll: number): void {
  // Stone, not snow: at 0.55-0.95 a boulder reads as a white card on the ridge.
  const shade = 0.42 + roll * 0.2
  color.setRGB(shade, shade * 0.98, shade * 0.94)
}

interface GeometryPart {
  geometry: BufferGeometry
  matrix: Matrix4
  color: number
}

function hashVertex(x: number, y: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x68e31da4)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

function mergeParts(parts: readonly GeometryPart[]): BufferGeometry {
  const prepared: BufferGeometry[] = []
  let vertexCount = 0

  for (const part of parts) {
    const flat = part.geometry.index === null ? part.geometry : part.geometry.toNonIndexed()
    flat.applyMatrix4(part.matrix)
    prepared.push(flat)
    vertexCount += flat.getAttribute('position').count
  }

  const positions = new Float32Array(vertexCount * 3)
  const normals = new Float32Array(vertexCount * 3)
  const colors = new Float32Array(vertexCount * 3)
  const color = new Color()
  let offset = 0

  for (let index = 0; index < prepared.length; index += 1) {
    const part = prepared[index]
    const position = part.getAttribute('position') as BufferAttribute
    const normal = part.getAttribute('normal') as BufferAttribute
    positions.set(position.array as Float32Array, offset * 3)
    normals.set(normal.array as Float32Array, offset * 3)

    color.setHex(parts[index].color)
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      const target = (offset + vertex) * 3
      colors[target] = color.r
      colors[target + 1] = color.g
      colors[target + 2] = color.b
    }
    offset += position.count
    part.dispose()
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new BufferAttribute(normals, 3))
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  geometry.computeBoundingSphere()
  return geometry
}

/** Trunk plus two stacked cones, 14 m tall before the instance scale. */
function createPineGeometry(): BufferGeometry {
  const trunk = new CylinderGeometry(0.28, 0.5, 3.2, 5, 1, true)
  const lower = new ConeGeometry(3.1, 8.4, 6, 1)
  const upper = new ConeGeometry(2.15, 6.8, 6, 1)
  const geometry = mergeParts([
    { geometry: trunk, color: 0x4b3a2a, matrix: new Matrix4().makeTranslation(0, 1.6, 0) },
    { geometry: lower, color: 0x33603b, matrix: new Matrix4().makeTranslation(0, 6.8, 0) },
    { geometry: upper, color: 0x2a5334, matrix: new Matrix4().makeTranslation(0, 10.6, 0) }
  ])
  trunk.dispose()
  lower.dispose()
  upper.dispose()
  return geometry
}

/** Trunk plus three rounded canopy lobes, 9 m tall before the instance scale. */
function createBroadleafGeometry(): BufferGeometry {
  const trunk = new CylinderGeometry(0.22, 0.42, 3.6, 5, 1, true)
  const lobes = new IcosahedronGeometry(1, 1)
  const geometry = mergeParts([
    { geometry: trunk, color: 0x5a4430, matrix: new Matrix4().makeTranslation(0, 1.8, 0) },
    {
      geometry: lobes,
      color: 0x3a6830,
      matrix: new Matrix4().compose(new Vector3(0, 5.2, 0), new Quaternion(), new Vector3(2.9, 2.3, 2.6))
    }
  ])
  trunk.dispose()
  lobes.dispose()
  return geometry
}

/**
 * Low-poly boulder: one icosahedron, vertices pushed in and out deterministically
 * by their coordinates so shared corners stay welded, then flat shading facets
 * the result.
 */
function createBoulderGeometry(): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 0)
  const position = geometry.getAttribute('position') as BufferAttribute

  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const x = position.getX(vertex)
    const y = position.getY(vertex)
    const z = position.getZ(vertex)
    const radius = 0.82 + hashVertex(Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000)) * 0.36
    position.setXYZ(vertex, x * radius, y * radius * 0.85, z * radius)
  }

  position.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()

  const box = geometry.boundingBox
  if (box !== null) {
    const half = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z)
    const inverse = half > 0 ? 1 / half : 1
    geometry.scale(inverse, inverse, inverse)
    geometry.translate(0, -box.min.y * inverse, 0)
  }
  geometry.computeBoundingSphere()
  return geometry
}
