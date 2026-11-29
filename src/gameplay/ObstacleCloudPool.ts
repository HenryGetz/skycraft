import {
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Camera
} from 'three'

import type { GraphicsTier, WeatherParams } from '../types'
import { createPuffAtlas } from './puffAtlas'
import { terrainHeight } from '../world/TerrainField'

export type ObstacleKind = 'cumulonimbus' | 'thermal' | 'stratus' | 'shear'

export interface Obstacle {
  kind: ObstacleKind
  /** Transform carrier: the wave spawner advances `.position.z` each frame. */
  cloud: Group
  /** Camera-relative cloud centre, mirrored for cheap collision maths. */
  position: Vector3
  /** Ellipsoid hitbox semi-axes, metres (visual spread shrunk for fair play). */
  halfExtent: Vector3
  /** Fraction of the ellipsoid that counts as the damaging core, 0..1. */
  core: number
  /** One-shot flag for the pickups (thermal lift, frost, shear shove). */
  used: boolean
  /** One-shot flag for core damage, so one storm can never hit twice. */
  damaged: boolean
  /** One-shot flag for the near-miss blip, fired on first approach. */
  near: boolean
  /** Balloon penetration this frame, 0 at the surface, 1 at the centre. */
  depth: number
  /** True while the balloon is inside the softening shell. */
  inside: boolean
  /** 0..1 lightning telegraph glow, written into the puff tint each frame. */
  charge: number
  active: boolean
  slot: number
  /** Kind pool this entry belongs to. */
  poolIndex: number
  /** First puff instance owned by this cloud. */
  base: number
  yaw: number
  size: number
  fade: number
  /**
   * Puff transforms, yaw applied once at spawn, plus the per-puff shading that
   * used to live only in the instance buffers. Keeping it here means the
   * back-to-front sort can permute instance slots every frame without ever
   * reading a value it already moved.
   */
  puffs: {
    x: number
    y: number
    z: number
    sx: number
    sy: number
    br: number
    bg: number
    bb: number
    tr: number
    tg: number
    tb: number
    inner: number
    tile: number
    spin: number
    alpha: number
  }[]
}

/**
 * One puff of the authored blueprint: offsets and billboard semi-axes in
 * metres, relative to the cloud centre. Written by hand so every bank reads as
 * one connected volume instead of a pile of separate blobs.
 */
interface Puff {
  x: number
  y: number
  z: number
  rx: number
  ry: number
}

interface Archetype {
  /** Visual half-extent, metres; also the fair-play frame. */
  spread: [number, number, number]
  /** Damaging inner core as a fraction of the hitbox. */
  core: number
  /** Cool shaded base and sunlit crown, hex. */
  base: string
  top: string
  capacity: number
  /** Sprite tiles (0..3) cycled across the puffs for silhouette variety. */
  tiles: number[]
  puffs: Puff[]
}

/** Every cloud keeps a fixed block of billboard instances in the one mesh. */
const MAX_PUFFS = 20
/**
 * Per-puff opacity. The atlas sprite is already soft (its core caps near 0.6),
 * so the bank only reads solid where three or four puffs stack; at 0.3 the
 * bright crowns dissolved into a bright sky and storms lost their anvils.
 */
const PUFF_ALPHA = 0.5
/**
 * Billboard aspect window, width : height. A puff that is stretched past this
 * reads as a diagonal ribbon or a paper pancake, so wide formations are built
 * from many near-round puffs placed side by side and never from one long quad.
 */
const MIN_ASPECT = 0.85
const MAX_ASPECT = 1.45
/** Clouds may never sit on the grass like a chalk smear. */
const MIN_CLOUD_CLEARANCE = 55
/** Fair-play shrink so a near miss never reads as a hit. */
const HITBOX_SHRINK = 0.88
const DESPAWN_Y = -9000
const DUST_TINT = new Color('#d8b184')
const STORM_TINT = new Color('#334155')

// Haze cross-fade window, metres of approach: 0 at 1500, solid by 1050. The
// old 880/620 window flattened every bank inside the corridor into a white
// smear, which is precisely where its internal structure has to survive.
const HAZE_OFF = 1500
const HAZE_ON = 1050

/**
 * Hazard clouds as soft billboard banks.
 *
 * One InstancedMesh, one draw call for every cloud in the sky: each puff is a
 * camera-facing quad sampling one tile of the four-puff atlas, tinted by its
 * height inside the parent cloud. Sizes are authored at 2.5-3.5x the old lobes
 * so a bank reads larger than the balloon, and the hitbox is an ellipsoid with
 * a narrow core, so the wispy shell envelops the player without ever acting
 * like a wall.
 */
const ARCHETYPES: Record<ObstacleKind, Archetype> = {
  // Broad billowing bank: flat base, shoulders, rising domes, trailing wisps.
  thermal: {
    spread: [46, 17, 22],
    core: 0.55,
    base: '#c7d9ef',
    top: '#fffdf7',
    capacity: 8,
    tiles: [0, 0, 2, 0, 0, 2, 0, 3],
    puffs: [
      { x: -30, y: -6, z: 2, rx: 15, ry: 7 },
      { x: -12, y: -7, z: -1, rx: 17, ry: 8 },
      { x: 8, y: -6.5, z: 1, rx: 17, ry: 8 },
      { x: 28, y: -7, z: -2, rx: 14, ry: 7 },
      { x: -26, y: 1, z: -2, rx: 15, ry: 10 },
      { x: -7, y: 2, z: 3, rx: 18, ry: 12 },
      { x: 13, y: 1.5, z: -3, rx: 17, ry: 11 },
      { x: 31, y: 0, z: 2, rx: 12, ry: 9 },
      { x: -17, y: 9, z: 0, rx: 12, ry: 10 },
      { x: 2, y: 12, z: 1, rx: 14, ry: 11 },
      { x: 19, y: 8, z: -2, rx: 11, ry: 9 },
      { x: -6, y: 15, z: -1, rx: 11, ry: 10 },
      { x: 10, y: 14, z: 2, rx: 10, ry: 9 },
      { x: -36, y: -1, z: 0, rx: 13, ry: 8 },
      { x: 37, y: -2, z: 1, rx: 12, ry: 8 },
      { x: -20, y: 6, z: 2, rx: 14, ry: 11 },
      { x: 22, y: 5, z: -2, rx: 13, ry: 10 },
      { x: 0, y: -3, z: 0, rx: 18, ry: 9 },
      { x: -28, y: 11, z: 1, rx: 10, ry: 9 }
    ]
  },
  // Sweeping shelf: long layered ellipsoids, thin height, wispy tails.
  stratus: {
    spread: [68, 9, 26],
    core: 0.6,
    base: '#9db8d8',
    top: '#ffffff',
    capacity: 8,
    tiles: [1, 1, 1, 1, 3, 1, 1, 3],
    puffs: [
      { x: -52, y: -1, z: 4, rx: 20, ry: 5 },
      { x: -32, y: 0.5, z: -3, rx: 22, ry: 6 },
      { x: -12, y: -1.5, z: 2, rx: 24, ry: 6.5 },
      { x: 9, y: 0, z: -4, rx: 24, ry: 6 },
      { x: 30, y: 1, z: 3, rx: 22, ry: 5.5 },
      { x: 50, y: -0.5, z: -2, rx: 19, ry: 5 },
      { x: -44, y: 3.5, z: -1, rx: 16, ry: 4 },
      { x: -22, y: 4, z: 4, rx: 18, ry: 4.5 },
      { x: 0, y: 3, z: -2, rx: 18, ry: 4.2 },
      { x: 22, y: 3.8, z: 1, rx: 16, ry: 4 },
      { x: 42, y: 2.6, z: -3, rx: 14, ry: 3.6 },
      { x: -60, y: -0.6, z: 0, rx: 12, ry: 3.4 },
      { x: 60, y: 0.2, z: 1, rx: 12, ry: 3.2 },
      { x: -6, y: -3.5, z: 0, rx: 20, ry: 3.4 },
      { x: 20, y: -4, z: 2, rx: 16, ry: 3 },
      { x: -30, y: -3.8, z: -2, rx: 14, ry: 2.8 }
    ]
  },
  // Anvil: dark wide base, thick rising body, broad flaring top.
  cumulonimbus: {
    spread: [46, 62, 30],
    core: 0.42,
    base: '#3b4d63',
    top: '#e2e8f0',
    capacity: 8,
    tiles: [2, 2, 0, 2, 0, 2, 1, 1],
    puffs: [
      { x: -24, y: -50, z: 2, rx: 20, ry: 9 },
      { x: 0, y: -52, z: -3, rx: 24, ry: 10 },
      { x: 24, y: -50, z: 3, rx: 19, ry: 9 },
      { x: -10, y: -44, z: 4, rx: 18, ry: 10 },
      { x: 12, y: -45, z: -4, rx: 17, ry: 10 },
      { x: -14, y: -28, z: 0, rx: 19, ry: 14 },
      { x: 10, y: -26, z: 2, rx: 18, ry: 14 },
      { x: -4, y: -8, z: -2, rx: 21, ry: 16 },
      { x: 8, y: 8, z: 1, rx: 18, ry: 14 },
      { x: -12, y: 12, z: -1, rx: 15, ry: 12 },
      { x: 0, y: 22, z: 0, rx: 18, ry: 12 },
      { x: -30, y: 44, z: -1, rx: 24, ry: 8 },
      { x: 0, y: 47, z: 1, rx: 30, ry: 9 },
      { x: 34, y: 44, z: -2, rx: 22, ry: 8 },
      { x: -14, y: 52, z: 2, rx: 20, ry: 7 },
      { x: 18, y: 53, z: -1, rx: 20, ry: 7 },
      { x: 0, y: 58, z: 0, rx: 16, ry: 6 },
      { x: 40, y: 50, z: 3, rx: 16, ry: 5 },
      { x: -36, y: 51, z: -3, rx: 15, ry: 5 },
      { x: 6, y: 38, z: 4, rx: 20, ry: 8 }
    ]
  },
  // Crosswind ribbons: elongated, diagonal, silver.
  shear: {
    spread: [58, 14, 18],
    core: 0.6,
    base: '#cfe0f2',
    top: '#ffffff',
    capacity: 8,
    tiles: [3, 3, 1, 3, 3, 1, 3, 1],
    puffs: [
      { x: -46, y: 6, z: 0, rx: 13, ry: 11 },
      { x: -30, y: 7.5, z: 2, rx: 12, ry: 11 },
      { x: -14, y: 6, z: -2, rx: 13, ry: 12 },
      { x: 2, y: 5, z: 1, rx: 14, ry: 12 },
      { x: 18, y: 4, z: -1, rx: 13, ry: 11 },
      { x: 34, y: 3, z: 2, rx: 12, ry: 10 },
      { x: 50, y: 2, z: -2, rx: 11, ry: 9 },
      { x: -38, y: -2, z: -1, rx: 11, ry: 9 },
      { x: -20, y: -3, z: 2, rx: 12, ry: 10 },
      { x: -4, y: -3.5, z: -1, rx: 13, ry: 10 },
      { x: 12, y: -4, z: 1, rx: 12, ry: 10 },
      { x: 28, y: -4.5, z: -2, rx: 11, ry: 9 },
      { x: 44, y: -4, z: 2, rx: 10, ry: 8 },
      { x: -8, y: 10, z: 0, rx: 10, ry: 9 },
      { x: 24, y: 8.5, z: -1, rx: 9, ry: 8 },
      { x: 6, y: 0, z: 0, rx: 14, ry: 12 }
    ]
  }
}

const VERTEX = /* glsl */ `
attribute vec3 iBase;
attribute vec3 iTop;
attribute float iInner;
attribute float iTile;
attribute float iSpin;
attribute float iAlpha;
attribute float iFlash;
attribute float iFade;

varying vec2 vUv;
varying vec3 vBase;
varying vec3 vTop;
varying float vInner;
varying float vAlpha;
varying float vFlash;
varying float vFade;
varying float vUp;
varying float vDepth;

void main() {
  // Billboard in view space: the instance matrix carries position and size,
  // the quad is rebuilt around the view-space centre so it always faces the
  // camera without a per-instance lookAt on the CPU.
  vec4 centre = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 mv = viewMatrix * modelMatrix * centre;

  float sx = length(instanceMatrix[0].xyz);
  float sy = length(instanceMatrix[1].xyz);

  float c = cos(iSpin);
  float s = sin(iSpin);
  vec2 corner = position.xy * 2.0;
  vec2 spun = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y);

  mv.xy += spun * vec2(sx, sy);
  vDepth = -mv.z;

  // 2x2 atlas: tile 0 is the canvas top-left, so the V offset is flipped.
  vec2 uv = position.xy + 0.5;
  float col = mod(iTile, 2.0);
  float row = floor(iTile * 0.5);
  vUv = uv * 0.5 + vec2(col, 1.0 - row) * 0.5;

  vBase = iBase;
  vTop = iTop;
  vInner = iInner;
  vAlpha = iAlpha;
  vFlash = iFlash;
  vFade = iFade;
  vUp = spun.y;

  gl_Position = projectionMatrix * mv;
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uFog;
uniform float uFogDensity;
uniform float uNearFade;
uniform float uStorm;

varying vec2 vUv;
varying vec3 vBase;
varying vec3 vTop;
varying float vInner;
varying float vAlpha;
varying float vFlash;
varying float vFade;
varying float vUp;
varying float vDepth;

void main() {
  float alpha = texture2D(uAtlas, vUv).a * vAlpha * vFade;
  // Near-camera dissolve: flying into the bank clears the puffs around the lens
  // instead of clipping a billboard across it. The mist overlay takes over.
  alpha *= smoothstep(uNearFade, uNearFade * 3.0, vDepth);
  if (alpha < 0.004) discard;

  // Vertical position inside the parent cloud drives the tint; each sprite is
  // lifted a little further by its own upper half, so every puff is lit from
  // above. Warm cream crowns, cool sky-blue bellies, slate storm bases.
  float lit = clamp(vInner * 0.72 + (vUp * 0.5 + 0.5) * 0.28, 0.0, 1.0);
  vec3 color = mix(vBase, vTop, smoothstep(0.04, 0.92, lit));
  color *= mix(0.9, 1.06, vUp * 0.5 + 0.5);

  // Lightning: an internal cool-white glow, additive so the telegraph reads
  // through the whole volume instead of lighting one puff.
  color += vec3(0.88, 0.95, 1.0) * vFlash;

  float haze = 1.0 - exp(-pow(vDepth * uFogDensity, 2.0));
  color = mix(color, uFog, clamp(haze, 0.0, 0.85));
  color = mix(color, color * 0.88 + vec3(0.012, 0.02, 0.03), uStorm);

  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** Per-frame atmosphere the puff shader needs, all scalars. */
export interface CloudView {
  /** Lightning flash level, 0..1. */
  flash: number
  /** Fog colour as a hex number. */
  fogColor: number
  /** Fog density, per metre. */
  fogDensity: number
  /** Storm grading, 0..1, pulls the palette into slate. */
  storm: number
  /** 0..1 lightning telegraph glow on the tower the bolt will leave from. */
  charge: number
}

interface KindPool {
  kind: ObstacleKind
  capacity: number
  free: number[]
  /** Index of this kind's first slot in the flat entry list. */
  first: number
}

export class ObstacleCloudPool {
  readonly group = new Group()
  readonly active: Obstacle[] = []

  private readonly mesh: InstancedMesh
  private readonly material: ShaderMaterial
  private readonly entries: Obstacle[] = []
  private readonly pools: KindPool[] = []
  private readonly matrices: Float32Array
  private readonly iBase: Float32Array
  private readonly iTop: Float32Array
  private readonly iInner: Float32Array
  private readonly iTile: Float32Array
  private readonly iSpin: Float32Array
  private readonly iAlpha: Float32Array
  private readonly iFlash: Float32Array
  private readonly iFade: Float32Array
  private readonly flashAttribute: InstancedBufferAttribute
  private readonly fadeAttribute: InstancedBufferAttribute
  private readonly baseColor = new Color()
  private readonly topColor = new Color()

  // Back-to-front sort scratch: no allocation, no closures, one entry at a time.
  private readonly sortKey = new Float32Array(MAX_PUFFS)
  private readonly sortOrder = new Uint8Array(MAX_PUFFS)

  constructor(_tier: GraphicsTier) {
    const kinds = Object.keys(ARCHETYPES) as ObstacleKind[]
    const total = kinds.reduce((sum, kind) => sum + ARCHETYPES[kind].capacity, 0)
    const puffs = total * MAX_PUFFS

    this.iBase = new Float32Array(puffs * 3)
    this.iTop = new Float32Array(puffs * 3)
    this.iInner = new Float32Array(puffs)
    this.iTile = new Float32Array(puffs)
    this.iSpin = new Float32Array(puffs)
    this.iAlpha = new Float32Array(puffs)
    this.iFlash = new Float32Array(puffs)
    this.iFade = new Float32Array(puffs)

    const geometry = new PlaneGeometry(1, 1)
    const attribute = (data: Float32Array, size: number): InstancedBufferAttribute => {
      const buffer = new InstancedBufferAttribute(data, size)
      buffer.setUsage(DynamicDrawUsage)
      return buffer
    }
    geometry.setAttribute('iBase', attribute(this.iBase, 3))
    geometry.setAttribute('iTop', attribute(this.iTop, 3))
    geometry.setAttribute('iInner', attribute(this.iInner, 1))
    geometry.setAttribute('iTile', attribute(this.iTile, 1))
    geometry.setAttribute('iSpin', attribute(this.iSpin, 1))
    geometry.setAttribute('iAlpha', attribute(this.iAlpha, 1))
    this.flashAttribute = attribute(this.iFlash, 1)
    geometry.setAttribute('iFlash', this.flashAttribute)
    this.fadeAttribute = attribute(this.iFade, 1)
    geometry.setAttribute('iFade', this.fadeAttribute)

    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uAtlas: { value: createPuffAtlas() },
        uFog: { value: new Color('#cbd8e4') },
        uFogDensity: { value: 0.00022 },
        uNearFade: { value: 16 },
        uStorm: { value: 0 }
      }
    })

    this.mesh = new InstancedMesh(geometry, this.material, puffs)
    this.mesh.name = 'hazard-clouds'
    this.mesh.frustumCulled = false
    this.mesh.count = puffs
    this.group.add(this.mesh)
    // The instance matrix buffer is written directly: no per-frame copy.
    this.matrices = this.mesh.instanceMatrix.array as Float32Array

    let first = 0
    let index = 0
    for (const kind of kinds) {
      const archetype = ARCHETYPES[kind]
      const free: number[] = []
      for (let slot = archetype.capacity - 1; slot >= 0; slot -= 1) free.push(slot)
      this.pools.push({ kind, capacity: archetype.capacity, free, first })
      for (let slot = 0; slot < archetype.capacity; slot += 1) {
        this.entries.push({
          kind,
          cloud: new Group(),
          position: new Vector3(),
          halfExtent: new Vector3(1, 1, 1),
          core: archetype.core,
          used: false,
          damaged: false,
          near: false,
          depth: 0,
          inside: false,
          charge: 0,
          active: false,
          slot,
          poolIndex: this.pools.length - 1,
          base: index * MAX_PUFFS,
          yaw: 0,
          size: 1,
          fade: 0,
          puffs: []
        })
        index += 1
      }
      first += archetype.capacity
    }
  }

  /**
   * Advances every live cloud and uploads the billboard transforms.
   *
   * `charge` is the 0..1 lightning telegraph: it lights the nearest storm tower
   * from the inside for the 1.5 s before the bolt lands.
   */
  update(camera: Camera, view: CloudView): void {
    this.active.length = 0
    const uniforms = this.material.uniforms
    uniforms.uStorm.value = Math.min(1, Math.max(0, view.storm)) * 0.45
    uniforms.uFogDensity.value = view.fogDensity
    if (view.fogColor >= 0) (uniforms.uFog.value as Color).setHex(view.fogColor)

    // The bolt always drops out of the nearest tower ahead, so that is the one
    // that has to glow during the telegraph.
    let charging: Obstacle | null = null
    let chargingAhead = Infinity
    for (const entry of this.entries) {
      if (!entry.active || entry.kind !== 'cumulonimbus') continue
      const ahead = camera.position.z - (entry.cloud.position.z + this.group.position.z)
      if (ahead < chargingAhead) {
        chargingAhead = ahead
        charging = entry
      }
    }

    let matricesDirty = false
    let fadeDirty = false
    let flashDirty = false

    for (const entry of this.entries) {
      if (!entry.active) continue
      this.active.push(entry)

      // Distance ahead of the balloon decides the haze cross-fade.
      const ahead = camera.position.z - (entry.cloud.position.z + this.group.position.z)
      const fade = 1 - Math.min(1, Math.max(0, (ahead - HAZE_ON) / (HAZE_OFF - HAZE_ON)))
      const fadeChanged = Math.abs(fade - entry.fade) > 0.004
      if (fadeChanged) entry.fade = fade

      const glow = entry === charging ? view.charge * 0.6 + view.flash * 0.3 : view.flash * 0.22
      const glowChanged = Math.abs(glow - entry.charge) > 0.004
      if (glowChanged) entry.charge = glow

      const x = entry.cloud.position.x
      const y = entry.cloud.position.y
      const z = entry.cloud.position.z
      const puffs = entry.puffs
      const count = puffs.length
      const order = this.sortOrder
      const keys = this.sortKey

      // Back-to-front by camera depth. Puffs of one cloud are the ones that
      // actually overlap on screen, so ordering them is what removes the hard
      // alpha-cut seams when a bank drifts past the lens.
      const cloudZ = z + this.group.position.z
      for (let i = 0; i < count; i += 1) {
        keys[i] = camera.position.z - (cloudZ + puffs[i].z)
        order[i] = i
      }
      // Insertion sort, farthest first: tiny n and already almost ordered.
      for (let i = 1; i < count; i += 1) {
        const held = order[i]
        const key = keys[held]
        let j = i - 1
        while (j >= 0 && keys[order[j]] < key) {
          order[j + 1] = order[j]
          j -= 1
        }
        order[j + 1] = held
      }

      for (let i = 0; i < count; i += 1) {
        const puff = puffs[order[i]]
        const instance = entry.base + i
        const offset = instance * 16
        this.matrices[offset] = puff.sx
        this.matrices[offset + 5] = puff.sy
        this.matrices[offset + 12] = x + puff.x
        this.matrices[offset + 13] = y + puff.y
        this.matrices[offset + 14] = z + puff.z
        this.iBase[instance * 3] = puff.br
        this.iBase[instance * 3 + 1] = puff.bg
        this.iBase[instance * 3 + 2] = puff.bb
        this.iTop[instance * 3] = puff.tr
        this.iTop[instance * 3 + 1] = puff.tg
        this.iTop[instance * 3 + 2] = puff.tb
        this.iInner[instance] = puff.inner
        this.iTile[instance] = puff.tile
        this.iSpin[instance] = puff.spin
        this.iAlpha[instance] = puff.alpha
        this.iFade[instance] = fade
        this.iFlash[instance] = glow
      }
      matricesDirty = true
      fadeDirty = true
      flashDirty = true
    }

    if (matricesDirty) this.mesh.instanceMatrix.needsUpdate = true
    if (fadeDirty) this.fadeAttribute.needsUpdate = true
    if (flashDirty) this.flashAttribute.needsUpdate = true
  }

  spawn(
    kind: ObstacleKind,
    x: number,
    y: number,
    z: number,
    weather: WeatherParams,
    scale = 1
  ): Obstacle | null {
    const pool = this.pools.find(candidate => candidate.kind === kind)
    if (pool === undefined || pool.free.length === 0) return null
    const slot = pool.free.pop() as number
    const entry = this.entries[pool.first + slot]
    const archetype = ARCHETYPES[kind]

    entry.active = true
    entry.used = false
    entry.damaged = false
    entry.near = false
    entry.depth = 0
    entry.inside = false
    entry.charge = 0
    entry.yaw = Math.random() * Math.PI * 2
    entry.size = (0.9 + Math.random() * 0.2) * Math.min(scale, 1.4)
    entry.halfExtent.set(archetype.spread[0], archetype.spread[1], archetype.spread[2]).multiplyScalar(entry.size * HITBOX_SHRINK)
    // World Z, because the cloud Z is relative to the scrolling cloud group.
    const worldZ = z + this.group.position.z
    const ground = terrainHeight(x, worldZ)
    const lifted = Math.max(y, ground + MIN_CLOUD_CLEARANCE)
    entry.cloud.position.set(x, lifted, z)
    entry.position.set(x, lifted, z)

    // Weather grading: storms pull the bank into slate, dust warms it.
    const dark = 1 - weather.skyDarkness * 0.45
    this.baseColor.set(archetype.base).multiplyScalar(dark)
    this.topColor.set(archetype.top).multiplyScalar(dark)
    if (weather.dust > 0.2) {
      this.baseColor.lerp(DUST_TINT, weather.dust * 0.4)
      this.topColor.lerp(DUST_TINT, weather.dust * 0.28)
    }
    if (weather.skyDarkness > 0.3) {
      this.baseColor.lerp(STORM_TINT, ((weather.skyDarkness - 0.3) / 0.7) * 0.5)
    }

    const cos = Math.cos(entry.yaw)
    const sin = Math.sin(entry.yaw)
    const puffs = archetype.puffs
    let minY = Infinity
    let maxY = -Infinity
    for (const puff of puffs) {
      minY = Math.min(minY, puff.y)
      maxY = Math.max(maxY, puff.y)
    }
    const span = Math.max(1, maxY - minY)

    entry.puffs.length = 0
    for (let i = 0; i < puffs.length && i < MAX_PUFFS; i += 1) {
      const puff = puffs[i]
      const spin = Math.random() * Math.PI * 2
      const jitter = 0.92 + Math.random() * 0.16
      const sx = puff.rx * entry.size * jitter
      // Keep width : height inside 0.85..1.45 whatever the blueprint says.
      const sy = Math.min(Math.max(puff.ry * entry.size * jitter, sx / MAX_ASPECT), sx / MIN_ASPECT)
      const inner = (puff.y - minY) / span
      const alpha = PUFF_ALPHA * (0.85 + Math.random() * 0.3)
      entry.puffs.push({
        x: (puff.x * cos - puff.z * sin) * entry.size,
        y: puff.y * entry.size,
        z: (puff.x * sin + puff.z * cos) * entry.size,
        sx,
        sy,
        br: this.baseColor.r,
        bg: this.baseColor.g,
        bb: this.baseColor.b,
        tr: this.topColor.r,
        tg: this.topColor.g,
        tb: this.topColor.b,
        inner,
        tile: archetype.tiles[i % archetype.tiles.length],
        spin,
        alpha
      })

      // First-frame values; update() re-writes every slot in depth order.
      const instance = entry.base + i
      this.writeInstanceBase(instance, sx, sy)
      this.iInner[instance] = inner
      this.iTile[instance] = entry.puffs[i].tile
      this.iSpin[instance] = spin
      this.iAlpha[instance] = alpha
      this.iBase[instance * 3] = this.baseColor.r
      this.iBase[instance * 3 + 1] = this.baseColor.g
      this.iBase[instance * 3 + 2] = this.baseColor.b
      this.iTop[instance * 3] = this.topColor.r
      this.iTop[instance * 3 + 1] = this.topColor.g
      this.iTop[instance * 3 + 2] = this.topColor.b
      this.iFlash[instance] = 0
      this.iFade[instance] = 0
    }
    for (let i = puffs.length; i < MAX_PUFFS; i += 1) this.zeroInstance(entry.base + i)

    this.mesh.instanceMatrix.needsUpdate = true
    this.geometryAttributes()
    return entry
  }

  release(entry: Obstacle): void {
    if (!entry.active) return
    entry.active = false
    entry.used = false
    entry.damaged = false
    entry.near = false
    entry.depth = 0
    entry.inside = false
    entry.charge = 0
    for (let i = 0; i < MAX_PUFFS; i += 1) this.zeroInstance(entry.base + i)
    entry.cloud.position.y = DESPAWN_Y
    entry.position.set(0, DESPAWN_Y, 0)
    this.pools[entry.poolIndex].free.push(entry.slot)
    this.mesh.instanceMatrix.needsUpdate = true
  }

  clear(): void {
    for (const entry of this.entries) this.release(entry)
    this.active.length = 0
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
      const baseY = entry.cloud.position.y - entry.halfExtent.y * 0.95
      out.set(worldX, baseY, worldZ)
      found = true
    }
    return found
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.mesh.dispose()
    this.group.removeFromParent()
  }

  /** Position and billboard size are the only matrix terms the shader reads. */
  private writeInstanceBase(instance: number, sx: number, sy: number): void {
    const offset = instance * 16
    this.matrices.fill(0, offset, offset + 16)
    this.matrices[offset] = sx
    this.matrices[offset + 5] = sy
    this.matrices[offset + 10] = 1
    this.matrices[offset + 15] = 1
  }

  private zeroInstance(instance: number): void {
    const offset = instance * 16
    this.matrices.fill(0, offset, offset + 16)
    this.iAlpha[instance] = 0
    this.iFlash[instance] = 0
    this.iFade[instance] = 0
  }

  private geometryAttributes(): void {
    const attributes = this.mesh.geometry.attributes
    attributes.iBase.needsUpdate = true
    attributes.iTop.needsUpdate = true
    attributes.iInner.needsUpdate = true
    attributes.iTile.needsUpdate = true
    attributes.iSpin.needsUpdate = true
    attributes.iAlpha.needsUpdate = true
    this.flashAttribute.needsUpdate = true
    this.fadeAttribute.needsUpdate = true
  }
}
