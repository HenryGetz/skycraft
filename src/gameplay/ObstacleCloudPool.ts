import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type Camera
} from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

import type { GraphicsTier, WeatherParams } from '../types'

export type ObstacleKind = 'cumulonimbus' | 'thermal' | 'stratus' | 'shear'

export interface Obstacle {
  kind: ObstacleKind
  /** Transform carrier: the wave spawner moves this down the corridor. */
  cloud: Group
  /** Local cloud centre, mirrored for cheap collision maths. */
  position: Vector3
  /** Collision radius after the fair-play shrink. */
  radius: number
  hit: boolean
  active: boolean
  /** Instanced slot inside the archetype mesh. */
  slot: number
  /** Archetype pool this entry belongs to, resolved at construction. */
  pool: KindPool
  /** Spawn-time yaw and size jitter, replayed into the matrix each frame. */
  yaw: number
  size: number
}

/**
 * One tier of a cloud: a ring of lobes at a fixed height. The base tier is wide
 * and flat, the tower narrows, the cap or anvil flattens out again — that stack
 * is what makes a cumulus read as a cumulus instead of a ball of lumps.
 */
interface Tier {
  /** Tier centre as a fraction of `spread[1]`, -1 (base) .. 1 (top). */
  y: number
  /** Horizontal radius multiplier over `spread[0]` / `spread[2]`. */
  width: number
  /** Lobe radius multiplier. */
  size: number
  /** Vertical squash of the lobes in this tier (1 = round). */
  squash: number
  /** Lobes in this tier. */
  lobes: number
  /** Colour multiplier for this tier. */
  tint: number
}

interface Archetype {
  /** Half-extent of the lobe centres: x, y, z, metres. */
  spread: [number, number, number]
  /** Lobe radius range, metres. */
  size: [number, number]
  /** Analytical hitbox radius before the fair-play shrink, metres. */
  radius: number
  /** Lit mass colour, per instance. */
  top: string
  /** Shaded base factor applied by the shader. */
  belly: number
  /** How many clouds of this kind can exist at once. */
  capacity: number
  layers: Tier[]
}

/** Fair-play shrink so a near miss never reads as a hit. */
const HITBOX_SHRINK = 0.82
const SUN_DIRECTION = new Vector3(-0.5, 0.79, 0.36).normalize()
const SKY_TINT = new Color('#93c5fd')
const DUST_TINT = new Color('#d8b184')
const STORM_TINT = new Color('#334155')

/**
 * Cloud hazards as four instanced draws, one per archetype.
 *
 * Silhouettes are sculpted from a merged lobe geometry: a flat underside with a
 * broad mid-body and rounded domes for cumulus, a sleek tapered shelf for
 * stratus, a dark base tapering into a wide flat anvil for cumulonimbus, and
 * stretched crosswind wisps for shear. The shader is a soft half-lambert with a
 * periwinkle sky bounce and a rim term; per-instance colour carries the weather.
 */
const ARCHETYPES: Record<ObstacleKind, Archetype> = {
  thermal: {
    spread: [16, 16, 13],
    size: [11, 16],
    radius: 21,
    top: '#fffaf0',
    belly: 0.84,
    capacity: 10,
    layers: [
      // Flat underside.
      { y: -0.68, width: 1, size: 0.92, squash: 0.46, lobes: 3, tint: 0.62 },
      // Broad mid-body.
      { y: -0.1, width: 1.05, size: 1, squash: 0.86, lobes: 3, tint: 0.86 },
      // Two or three lush domes rising from the top.
      { y: 0.52, width: 0.62, size: 0.94, squash: 1.08, lobes: 2, tint: 0.98 },
      { y: 0.9, width: 0.3, size: 0.72, squash: 1.12, lobes: 1, tint: 1 }
    ]
  },
  stratus: {
    spread: [30, 5, 19],
    size: [16, 24],
    radius: 26,
    top: '#f8fbff',
    belly: 0.78,
    capacity: 8,
    layers: [
      { y: -0.42, width: 1, size: 1, squash: 0.36, lobes: 5, tint: 0.58 },
      { y: 0.34, width: 0.8, size: 0.86, squash: 0.3, lobes: 3, tint: 0.92 }
    ]
  },
  cumulonimbus: {
    spread: [24, 42, 18],
    size: [14, 21],
    radius: 29,
    top: '#dbe7f3',
    belly: 0.58,
    capacity: 8,
    layers: [
      // Broad dark base.
      { y: -0.78, width: 1.1, size: 1, squash: 0.5, lobes: 4, tint: 0.5 },
      // Tower.
      { y: -0.15, width: 0.72, size: 0.98, squash: 1.05, lobes: 3, tint: 0.76 },
      { y: 0.48, width: 0.6, size: 0.86, squash: 1.1, lobes: 2, tint: 0.9 },
      // Flat-topped anvil, wider than the tower.
      { y: 0.94, width: 1.5, size: 0.62, squash: 0.24, lobes: 3, tint: 1 }
    ]
  },
  shear: {
    spread: [26, 6, 13],
    size: [13, 18],
    radius: 24,
    top: '#f1f5f9',
    belly: 0.7,
    capacity: 8,
    layers: [
      { y: -0.5, width: 1.2, size: 0.82, squash: 0.28, lobes: 3, tint: 0.55 },
      { y: 0.05, width: 1, size: 0.7, squash: 0.24, lobes: 3, tint: 0.88 },
      { y: 0.52, width: 0.66, size: 0.5, squash: 0.22, lobes: 2, tint: 1 }
    ]
  }
}

const VERTEX = /* glsl */ `
attribute vec3 cloudTint;
varying vec3 vTint;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  #ifdef USE_INSTANCING_COLOR
    vTint = cloudTint * instanceColor;
  #else
    vTint = cloudTint;
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSky;
uniform vec3 uRim;
uniform vec3 uFog;
uniform float uBelly;
uniform float uFlash;
uniform float uStorm;

varying vec3 vTint;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
  vec3 normal = normalize(vNormalW);
  vec3 view = normalize(cameraPosition - vWorld);

  // Half-lambert wrap: no hard terminator, so the shaded side stays luminous
  // instead of reading as clay. Sky bounce tints undersides periwinkle.
  float wrap = dot(normal, uSunDir) * 0.5 + 0.5;
  float hemi = normal.y * 0.5 + 0.5;

  vec3 base = vTint * mix(uBelly, 1.0, smoothstep(0.12, 0.9, hemi));
  vec3 color = base * mix(0.82, 1.12, wrap);
  color = mix(color, color * uSky, 0.3 * (1.0 - hemi));

  // Silver lining: soft scatter that only shows against the sky.
  float rim = pow(1.0 - max(dot(normal, view), 0.0), 2.6);
  color += uRim * rim * (0.22 + 0.55 * wrap);

  float distance = length(vWorld - cameraPosition);
  float haze = 1.0 - exp(-pow(distance * 0.00052, 2.0));
  color = mix(color, uFog, clamp(haze, 0.0, 0.7));

  color += uFlash * vec3(0.92, 0.97, 1.0);
  color = mix(color, color * 0.7 + uSky * 0.08, uStorm * 0.5);

  gl_FragColor = vec4(clamp(color, 0.0, 1.6), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

interface KindPool {
  kind: ObstacleKind
  mesh: InstancedMesh
  material: ShaderMaterial
  capacity: number
  free: number[]
}

/** Deterministic per-lobe RNG so an archetype builds the same silhouette. */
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
 * Icosphere with deterministic organic displacement, welded, plus a baked
 * crown-to-belly tint in `cloudTint`.
 */
function createLobe(source: IcosahedronGeometry): BufferGeometry {
  const geometry = mergeVertices(source.clone())
  const position = geometry.getAttribute('position') as BufferAttribute
  const tints = new Float32Array(position.count * 3)

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index)
    const y = position.getY(index)
    const z = position.getZ(index)
    const bump =
      1 +
      0.13 * Math.sin(3.1 * x + 2.3 * y) +
      0.07 * Math.sin(4.7 * z + 1.3 * x) +
      0.05 * Math.cos(5.9 * y - 2.1 * z)
    position.setXYZ(index, x * bump, y * bump * 0.95, z * bump * 0.97)

    const crown = Math.min(1, Math.max(0, y * 0.5 + 0.5))
    tints[index * 3] = 0.74 + 0.26 * crown
    tints[index * 3 + 1] = 0.8 + 0.2 * crown
    tints[index * 3 + 2] = 0.9 + 0.1 * crown
  }

  position.needsUpdate = true
  geometry.deleteAttribute('uv')
  geometry.setAttribute('cloudTint', new BufferAttribute(tints, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** One merged geometry per archetype: every lobe is one transformed copy. */
function buildArchetype(archetype: Archetype, seed: number): BufferGeometry {
  const random = mulberry32(seed)
  const base = createLobe(new IcosahedronGeometry(1, 2))
  const lobes: BufferGeometry[] = []
  const matrix = new Matrix4()
  const offset = new Vector3()
  const scale = new Vector3()
  const spin = new Quaternion()
  const tint = new Color()
  const white = new Color(1, 1, 1)

  for (const tier of archetype.layers) {
    const radiusX = archetype.spread[0] * tier.width
    const radiusZ = archetype.spread[2] * tier.width
    for (let lobe = 0; lobe < tier.lobes; lobe += 1) {
      const first = lobe === 0
      offset.set(
        first ? 0 : (random() * 2 - 1) * radiusX,
        archetype.spread[1] * tier.y + (first ? 0 : (random() * 2 - 1) * archetype.spread[1] * 0.1),
        first ? 0 : (random() * 2 - 1) * radiusZ
      )
      const size = (archetype.size[0] + random() * (archetype.size[1] - archetype.size[0])) * tier.size
      const radial = Math.min(1, Math.abs(offset.x) / (radiusX || 1) + Math.abs(offset.z) / (radiusZ || 1))
      const shrunk = size * (1 - 0.16 * radial)
      scale.set(shrunk * (1.06 + random() * 0.16), shrunk * tier.squash, shrunk * (1.02 + random() * 0.12))
      spin.setFromAxisAngle(new Vector3(0, 1, 0), random() * Math.PI * 2)
      matrix.compose(offset, spin, scale)

      const copy = base.clone()
      copy.applyMatrix4(matrix)
      const shade = 0.88 + tier.tint * 0.18
      tint.copy(white).multiplyScalar(shade)
      const attribute = copy.getAttribute('cloudTint') as BufferAttribute
      for (let index = 0; index < attribute.count; index += 1) {
        attribute.setXYZ(index, attribute.getX(index) * tint.r, attribute.getY(index) * tint.g, attribute.getZ(index) * tint.b)
      }
      lobes.push(copy)
    }
  }

  const merged = mergeGeometries(lobes, false) ?? base
  merged.computeBoundingSphere()
  for (const lobe of lobes) if (lobe !== merged) lobe.dispose()
  base.dispose()
  return merged
}

export class ObstacleCloudPool {
  readonly group = new Group()
  readonly active: Obstacle[] = []

  private readonly pools: KindPool[]
  private readonly entries: Obstacle[] = []
  private readonly matrix = new Matrix4()
  private readonly quaternion = new Quaternion()
  private readonly euler = new Euler()
  private readonly scale = new Vector3()
  private readonly tint = new Color()

  constructor(_tier: GraphicsTier) {
    const seeds: Record<ObstacleKind, number> = {
      thermal: 0x1b873593,
      stratus: 0x2545f491,
      cumulonimbus: 0x51ed2701,
      shear: 0x27d4eb2d
    }

    this.pools = (Object.keys(ARCHETYPES) as ObstacleKind[]).map(kind => {
      const archetype = ARCHETYPES[kind]
      const geometry = buildArchetype(archetype, seeds[kind])
      const material = new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uSunDir: { value: SUN_DIRECTION },
          uSky: { value: SKY_TINT },
          uRim: { value: new Color('#fff1d6') },
          uFog: { value: new Color('#cbd8e4') },
          uBelly: { value: archetype.belly },
          uFlash: { value: 0 },
          uStorm: { value: 0 }
        }
      })
      const mesh = new InstancedMesh(geometry, material, archetype.capacity)
      mesh.name = `hazard-cloud-${kind}`
      mesh.frustumCulled = false
      mesh.count = archetype.capacity
      this.clearMesh(mesh, archetype.capacity)
      this.group.add(mesh)

      const free: number[] = []
      for (let slot = archetype.capacity - 1; slot >= 0; slot -= 1) free.push(slot)
      return { kind, mesh, material, capacity: archetype.capacity, free }
    })

    for (const pool of this.pools) {
      for (let slot = 0; slot < pool.capacity; slot += 1) {
        this.entries.push({
          kind: pool.kind,
          pool,
          cloud: new Group(),
          position: new Vector3(),
          radius: 10,
          hit: false,
          active: false,
          slot,
          yaw: 0,
          size: 1
        })
      }
    }
  }

  update(
    _camera: Camera,
    elapsed: number,
    _delta: number,
    flash = 0,
    fogColor = -1,
    storm = 0
  ): void {
    this.active.length = 0
    const darkness = Math.min(1, Math.max(0, storm))
    const pulse = Math.max(0, 0.5 + 0.5 * Math.sin(elapsed * 7.3)) * 0.22 * darkness
    for (const pool of this.pools) {
      const telegraph = pool.kind === 'cumulonimbus' ? pulse : 0
      pool.material.uniforms.uFlash.value = flash * 0.5 + telegraph
      pool.material.uniforms.uStorm.value = darkness * 0.6
      if (fogColor >= 0) (pool.material.uniforms.uFog.value as Color).setHex(fogColor)
    }

    for (const entry of this.entries) {
      if (!entry.active) continue
      entry.position.copy(entry.cloud.position)
      this.active.push(entry)
      this.writeMatrix(entry)
    }

    for (const pool of this.pools) {
      pool.mesh.instanceMatrix.needsUpdate = true
      if (pool.mesh.instanceColor !== null) pool.mesh.instanceColor.needsUpdate = true
    }
  }

  spawn(kind: ObstacleKind, x: number, y: number, z: number, weather: WeatherParams): Obstacle | null {
    const pool = this.pools.find(candidate => candidate.kind === kind)
    if (pool === undefined || pool.free.length === 0) return null
    const slot = pool.free.pop() as number
    const entry = this.entries.find(candidate => candidate.pool === pool && candidate.slot === slot)
    if (entry === undefined) return null

    const archetype = ARCHETYPES[kind]
    entry.active = true
    entry.hit = false
    entry.radius = archetype.radius * HITBOX_SHRINK
    entry.yaw = Math.random() * Math.PI * 2
    entry.size = 0.9 + Math.random() * 0.2
    entry.cloud.position.set(x, y, z)
    entry.position.set(x, y, z)
    this.writeMatrix(entry)

    // Weather grading: storms pull the cluster into slate, dust warms it.
    const dark = 1 - weather.skyDarkness * 0.5
    this.tint.set(archetype.top).multiplyScalar(dark)
    if (weather.dust > 0.2) this.tint.lerp(DUST_TINT, weather.dust * 0.4)
    if (weather.skyDarkness > 0.35) this.tint.lerp(STORM_TINT, (weather.skyDarkness - 0.35) / 0.65 * 0.5)
    pool.mesh.setColorAt(slot, this.tint)
    if (pool.mesh.instanceColor !== null) pool.mesh.instanceColor.needsUpdate = true

    return entry
  }

  release(entry: Obstacle): void {
    if (!entry.active) return
    entry.active = false
    entry.hit = false
    entry.cloud.position.y = -9000
    entry.pool.mesh.setMatrixAt(entry.slot, this.matrix.makeScale(0, 0, 0))
    entry.pool.mesh.instanceMatrix.needsUpdate = true
    entry.pool.free.push(entry.slot)
    entry.position.set(0, -9000, 0)
  }

  clear(): void {
    for (const entry of this.entries) this.release(entry)
    this.active.length = 0
  }

  private writeMatrix(entry: Obstacle): void {
    this.euler.set(0, entry.yaw, 0)
    this.quaternion.setFromEuler(this.euler)
    this.scale.setScalar(entry.size)
    this.matrix.compose(entry.cloud.position, this.quaternion, this.scale)
    entry.pool.mesh.setMatrixAt(entry.slot, this.matrix)
  }

  private clearMesh(mesh: InstancedMesh, capacity: number): void {
    this.matrix.makeScale(0, 0, 0)
    this.tint.setRGB(1, 1, 1)
    for (let slot = 0; slot < capacity; slot += 1) {
      mesh.setMatrixAt(slot, this.matrix)
      mesh.setColorAt(slot, this.tint)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true
  }

  dispose(): void {
    for (const pool of this.pools) {
      pool.mesh.geometry.dispose()
      pool.material.dispose()
      pool.mesh.dispose()
    }
    this.group.removeFromParent()
  }
}
