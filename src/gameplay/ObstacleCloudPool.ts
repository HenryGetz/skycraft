import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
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
  /** 0..1 haze cross-fade, last value written to the instance attribute. */
  fade: number
}

/**
 * One puff of the authored blueprint. Positions and radii in metres, relative
 * to the cloud centre. Blueprints are hand-written rather than generated so
 * every secondary puff is mathematically inside the core's overlap radius:
 * a cloud is one connected volume, never a snowman or a floating disc.
 */
interface Puff {
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
  /** Multiplier over the archetype's lit colour. */
  tint: number
}

interface Archetype {
  /** Half-extent of the blueprint, metres; also the fair-play frame. */
  spread: [number, number, number]
  /** Analytical hitbox radius before the fair-play shrink, metres. */
  radius: number
  /** Lit mass colour, per instance. */
  top: string
  /** Shaded base factor applied by the shader. */
  belly: number
  /** How many clouds of this kind can exist at once. */
  capacity: number
  puffs: Puff[]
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
  // Wide, flat-bottomed cumulus: 2.2 : 1 : 1.4. One broad base carries four
  // shoulder puffs and two domes; every centre sits well inside the core.
  thermal: {
    spread: [17, 11, 11],
    radius: 21,
    top: '#fffbeb',
    belly: 0.66,
    capacity: 10,
    puffs: [
      { x: 0, y: -2.4, z: 0, rx: 15.5, ry: 6.4, rz: 10.5, tint: 0.9 },
      { x: -10.5, y: -1.2, z: 1.6, rx: 8.6, ry: 5.2, rz: 7.2, tint: 0.94 },
      { x: 10, y: -1.6, z: -1.2, rx: 8.4, ry: 5, rz: 7, tint: 0.94 },
      { x: -4.6, y: 2.6, z: -3.4, rx: 7.4, ry: 5.4, rz: 6.4, tint: 1 },
      { x: 4.2, y: 3.1, z: 2.8, rx: 7.2, ry: 5.6, rz: 6.2, tint: 1 },
      { x: 0, y: 4.6, z: -0.6, rx: 6.4, ry: 5.2, rz: 5.6, tint: 1.04 }
    ]
  },
  // Sleek shelf: 4.0 : 0.45 : 1.8, layered wide ellipsoids, no vertical stack.
  stratus: {
    spread: [30, 5, 14],
    radius: 26,
    top: '#f8fbff',
    belly: 0.8,
    capacity: 8,
    puffs: [
      { x: 0, y: 0, z: 0, rx: 28, ry: 3.6, rz: 13, tint: 0.96 },
      { x: -17, y: -0.8, z: 2.6, rx: 13, ry: 3, rz: 8.6, tint: 0.92 },
      { x: 16, y: 0.5, z: -2.2, rx: 12, ry: 2.8, rz: 8.2, tint: 1 },
      { x: -6.5, y: 1.6, z: -1.4, rx: 10.5, ry: 2.6, rz: 7.4, tint: 1.03 },
      { x: 7, y: -1.4, z: 3.2, rx: 10, ry: 2.5, rz: 7, tint: 0.9 }
    ]
  },
  // Storm tower: dark slate base, rising column, wide flat anvil on top.
  cumulonimbus: {
    spread: [24, 30, 18],
    radius: 29,
    top: '#475569',
    belly: 0.48,
    capacity: 8,
    puffs: [
      { x: 0, y: -18, z: 0, rx: 21, ry: 7.5, rz: 14, tint: 0.86 },
      { x: -11, y: -15.5, z: 2, rx: 10, ry: 6.4, rz: 9, tint: 0.9 },
      { x: 11, y: -16.5, z: -2, rx: 9.6, ry: 6, rz: 8.6, tint: 0.9 },
      { x: -3, y: -6, z: -1, rx: 12.5, ry: 9.5, rz: 10.5, tint: 0.98 },
      { x: 5, y: 2, z: 1.5, rx: 10.5, ry: 9.5, rz: 9, tint: 1.02 },
      { x: -1, y: 9, z: -1, rx: 9.5, ry: 8, rz: 8.4, tint: 1.04 },
      { x: 0, y: 17.5, z: 0, rx: 20, ry: 5.2, rz: 12, tint: 1.06 },
      { x: -12, y: 18.5, z: 1.5, rx: 9, ry: 3.6, rz: 7.5, tint: 1.04 },
      { x: 12, y: 18, z: -1.5, rx: 8.6, ry: 3.4, rz: 7.2, tint: 1.02 }
    ]
  },
  // Crosswind streak: long, thin, cool silver.
  shear: {
    spread: [26, 5, 10],
    radius: 24,
    top: '#cbd5e1',
    belly: 0.78,
    capacity: 8,
    puffs: [
      { x: 0, y: 0, z: 0, rx: 25, ry: 3, rz: 9.5, tint: 0.96 },
      { x: -16, y: 0.6, z: 1.8, rx: 10, ry: 2.4, rz: 6.4, tint: 1.02 },
      { x: 15, y: -0.7, z: -1.6, rx: 9.6, ry: 2.2, rz: 6, tint: 0.92 },
      { x: 4, y: 1.2, z: 2.2, rx: 8.4, ry: 2, rz: 5.4, tint: 1.04 }
    ]
  }
}

// Haze cross-fade window, metres of approach: 0 at 880, fully solid by 620.
const HAZE_OFF = 880
const HAZE_ON = 620

const VERTEX = /* glsl */ `
attribute vec3 cloudTint;
attribute float aFade;
varying vec3 vTint;
varying float vFade;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
  vFade = aFade;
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
varying float vFade;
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
  // Clouds spawn 760 m ahead, which was close enough to watch one blink into
  // existence. Cross-fading out of the fog colour over the first few hundred
  // metres of approach makes them condense instead of pop.
  color = mix(uFog, color, vFade);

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
  fade: InstancedBufferAttribute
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

/**
 * One merged geometry per archetype: every blueprint puff is one transformed,
 * tinted copy of a single 80-triangle lobe. No per-instance randomness, so the
 * silhouette is exactly the authored one at every spawn.
 */
function buildArchetype(archetype: Archetype): BufferGeometry {
  const base = createLobe(new IcosahedronGeometry(1, 1))
  const lobes: BufferGeometry[] = []
  const matrix = new Matrix4()
  const offset = new Vector3()
  const scale = new Vector3()
  const spin = new Quaternion()
  const tint = new Color()

  for (const puff of archetype.puffs) {
    offset.set(puff.x, puff.y, puff.z)
    scale.set(puff.rx, puff.ry, puff.rz)
    spin.setFromAxisAngle(new Vector3(0, 1, 0), puff.x * 0.05 + puff.z * 0.03)
    matrix.compose(offset, spin, scale)

    const copy = base.clone()
    copy.applyMatrix4(matrix)
    tint.setScalar(puff.tint)
    const attribute = copy.getAttribute('cloudTint') as BufferAttribute
    for (let index = 0; index < attribute.count; index += 1) {
      attribute.setXYZ(index, attribute.getX(index) * tint.r, attribute.getY(index) * tint.g, attribute.getZ(index) * tint.b)
    }
    lobes.push(copy)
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
    this.pools = (Object.keys(ARCHETYPES) as ObstacleKind[]).map(kind => {
      const archetype = ARCHETYPES[kind]
      const geometry = buildArchetype(archetype)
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
      const fade = new InstancedBufferAttribute(new Float32Array(archetype.capacity), 1)
      geometry.setAttribute('aFade', fade)
      const mesh = new InstancedMesh(geometry, material, archetype.capacity)
      mesh.name = `hazard-cloud-${kind}`
      mesh.frustumCulled = false
      mesh.count = archetype.capacity
      this.clearMesh(mesh, archetype.capacity)
      this.group.add(mesh)

      const free: number[] = []
      for (let slot = archetype.capacity - 1; slot >= 0; slot -= 1) free.push(slot)
      return { kind, mesh, material, capacity: archetype.capacity, free, fade }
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
          size: 1,
          fade: 0
        })
      }
    }
  }

  update(
    camera: Camera,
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
      // Distance ahead of the balloon decides the haze cross-fade.
      const ahead = camera.position.z - (entry.cloud.position.z + this.group.position.z)
      const fade = 1 - Math.min(1, Math.max(0, (ahead - HAZE_ON) / (HAZE_OFF - HAZE_ON)))
      if (Math.abs(fade - entry.fade) > 0.004) {
        entry.fade = fade
        entry.pool.fade.array[entry.slot] = fade
        entry.pool.fade.needsUpdate = true
      }
      this.active.push(entry)
      this.writeMatrix(entry)
    }

    for (const pool of this.pools) {
      pool.mesh.instanceMatrix.needsUpdate = true
      if (pool.mesh.instanceColor !== null) pool.mesh.instanceColor.needsUpdate = true
    }
  }

  spawn(kind: ObstacleKind, x: number, y: number, z: number, weather: WeatherParams, scale = 1): Obstacle | null {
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
    entry.size = (0.9 + Math.random() * 0.2) * Math.min(scale, 1.4)
    entry.cloud.position.set(x, y, z)
    entry.position.set(x, y, z)
    this.writeMatrix(entry)

    // Weather grading: storms pull the cluster into slate, dust warms it.
    const dark = 1 - weather.skyDarkness * 0.55
    this.tint.set(archetype.top).multiplyScalar(dark)
    if (weather.dust > 0.2) this.tint.lerp(DUST_TINT, weather.dust * 0.4)
    if (weather.skyDarkness > 0.3) this.tint.lerp(STORM_TINT, (weather.skyDarkness - 0.3) / 0.7 * 0.62)
    pool.mesh.setColorAt(slot, this.tint)
    if (pool.mesh.instanceColor !== null) pool.mesh.instanceColor.needsUpdate = true
    entry.fade = 0
    pool.fade.array[slot] = 0
    pool.fade.needsUpdate = true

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

  /**
   * Base of the nearest active cumulonimbus ahead of the camera, in world
   * space. Lightning starts there, so bolts come out of a tower the player can
   * actually see instead of from an arbitrary point in the sky.
   */
  stormBase(camera: Camera, out: Vector3): boolean {
    let best = -Infinity
    let found = false
    for (const entry of this.active) {
      if (entry.kind !== 'cumulonimbus') continue
      const worldX = entry.cloud.position.x
      const worldZ = entry.cloud.position.z + this.group.position.z
      const ahead = camera.position.z - worldZ
      if (ahead < 60) continue
      if (ahead > best) continue
      best = ahead
      const baseY = entry.cloud.position.y - 30 * entry.size
      out.set(worldX, baseY, worldZ)
      found = true
    }
    return found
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
