import {
  AdditiveBlending,
  Matrix4,
  BufferAttribute,
  DoubleSide,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  Points,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
  type Camera,
  type Scene
} from 'three'

import rainVert from '../shaders/rain.vert?raw'
import rainFrag from '../shaders/rain.frag?raw'
import snowVert from '../shaders/snow.vert?raw'
import snowFrag from '../shaders/snow.frag?raw'
import dustVert from '../shaders/dust.vert?raw'
import dustFrag from '../shaders/dust.frag?raw'

import type { GraphicsTier, WeatherParams } from '../types'

/** How far ahead of the camera precipitation wraps, metres. */
const SPAWN_HEIGHT = 190
const SPAWN_RADIUS = 120

const COUNTS: Record<GraphicsTier, { rain: number; snow: number; dust: number }> = {
  high: { rain: 9000, snow: 6000, dust: 4200 },
  medium: { rain: 3600, snow: 2400, dust: 1600 }
}

/** Seconds of cool glow before a bolt lands, and how far ahead it lands. */
const TELEGRAPH = 1.5
const STRIKE_AHEAD = 420
const TELEGRAPH_INTENSITY = 260

/** Bolt pool size, ribbon resolution and lifetimes. */
const BOLT_COUNT = 3
const BOLT_MAIN = 16
const BOLT_BRANCH = 5
const BOLT_POINTS = BOLT_MAIN + BOLT_BRANCH * 2
const BOLT_VERTICES = BOLT_POINTS * 2
const BOLT_LIFE = 0.22
/** Cloud base above the target when no strike origin has been supplied. */
const BOLT_RISE = 520
const BOLT_GLOW_SCALE = 2.6
const BOLT_GLOW_OPACITY = 0.35
/** How long the white flash boost takes to fall from 1 to 0. */
const FLASH_DECAY = 0.2
/** Where the two branches leave the main channel, as a fraction down. */
const BRANCH_SPLITS: readonly number[] = [0.3, 0.55]

/**
 * Bolt opacity over its 220 ms life: two hard flashes with a dim gap. Each row
 * is [start age, end age, opacity].
 */
const BOLT_FLICKER: readonly (readonly [number, number, number])[] = [
  [0, 0.055, 1],
  [0.055, 0.1, 0.12],
  [0.1, 0.185, 0.9],
  [0.185, 0.22, 0]
]

function boltFlicker(age: number): number {
  for (const [start, end, level] of BOLT_FLICKER) {
    if (age >= start && age < end) return level
  }
  return 0
}

interface BoltSlot {
  readonly group: Group
  readonly corePositions: BufferAttribute
  readonly glowPositions: BufferAttribute
  readonly coreMaterial: MeshBasicMaterial
  readonly glowMaterial: MeshBasicMaterial
  age: number
  active: boolean
}

/**
 * Zero-CPU-loop precipitation: every drop is placed and animated in the vertex
 * shader, and the only per-frame work is writing a handful of uniforms.
 */
export class PrecipitationSystem {
  readonly group = new Group()

  private readonly rain: Mesh
  private readonly snow: Points
  private readonly dust: Points
  private readonly rainbow: Mesh
  private readonly bolts: BoltSlot[] = []
  private boltCursor = 0
  /** Cloud base for the next bolt; only used when hasStrikeOrigin is set. */
  private readonly strikeOrigin = new Vector3()
  private hasStrikeOrigin = false

  private readonly flashLight: PointLight
  private readonly telegraphLight: PointLight
  private rainbowFade = 0
  /** Seconds left on the current warning glow; 0 when no strike is brewing. */
  private telegraph = 0
  private readonly telegraphTarget = new Vector3()
  private readonly cameraRight = new Vector3()
  private readonly cameraMatrix = new Matrix4()
  private readonly cameraUp = new Vector3()
  private readonly cameraPos = new Vector3()
  private readonly cameraForward = new Vector3()
  private readonly wind = new Vector3()
  private readonly boltRight = new Vector3()
  private readonly boltView = new Vector3()
  private glowScale = 1
  private readonly boltTop = new Vector3()
  private readonly mainPoints = Array.from({ length: BOLT_MAIN }, () => new Vector3())

  constructor(tier: GraphicsTier, private readonly scene: Scene) {
    const counts = COUNTS[tier]

    // --- rain -------------------------------------------------------------
    const rainGeometry = new BufferGeometry()
    const rainPositions = new Float32Array(counts.rain * 6 * 3)
    const rainRandom = new Float32Array(counts.rain * 6 * 2)
    const rainCorner = new Float32Array(counts.rain * 6 * 2)
    for (let drop = 0; drop < counts.rain; drop += 1) {
      const x = (Math.random() * 2 - 1) * SPAWN_RADIUS
      const y = Math.random() * SPAWN_HEIGHT
      const z = (Math.random() * 2 - 1) * SPAWN_RADIUS
      const seed = Math.random()
      const phase = Math.random()
      for (let vertex = 0; vertex < 6; vertex += 1) {
        const index = drop * 6 + vertex
        rainPositions[index * 3] = x
        rainPositions[index * 3 + 1] = y
        rainPositions[index * 3 + 2] = z
        rainRandom[index * 2] = seed
        rainRandom[index * 2 + 1] = phase
        // quad corners: 0,1,2 then 3,4,5 (two triangles)
        const corners = [
          [-1, 0],
          [1, 0],
          [1, 1],
          [-1, 0],
          [1, 1],
          [-1, 1]
        ]
        rainCorner[index * 2] = corners[vertex][0]
        rainCorner[index * 2 + 1] = corners[vertex][1]
      }
    }
    rainGeometry.setAttribute('position', new BufferAttribute(rainPositions, 3))
    rainGeometry.setAttribute('aRandom', new BufferAttribute(rainRandom, 2))
    rainGeometry.setAttribute('aCorner', new BufferAttribute(rainCorner, 2))

    const rainMaterial = new ShaderMaterial({
      vertexShader: rainVert,
      fragmentShader: rainFrag,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uWind: { value: new Vector3() },
        uGravity: { value: 52 },
        uSpawnHeight: { value: SPAWN_HEIGHT },
        uSpawnRadius: { value: SPAWN_RADIUS },
        uDropLength: { value: 2.1 },
        uOpacity: { value: 0.65 },
        uCamera: { value: new Vector3() },
        uRight: { value: new Vector3(1, 0, 0) },
        uUp: { value: new Vector3(0, 1, 0) },
        uColor: { value: new Color(0.72, 0.78, 0.9) }
      },
      transparent: true,
      depthWrite: false,
      // The billboard triangles wind clockwise as seen by the camera, so the
      // default FrontSide culled every drop: the storm rendered bone dry.
      side: DoubleSide
    })
    this.rain = new Mesh(rainGeometry, rainMaterial)
    this.rain.frustumCulled = false

    // --- snow -------------------------------------------------------------
    const snowGeometry = new BufferGeometry()
    const snowPositions = new Float32Array(counts.snow * 3)
    const snowSeed = new Float32Array(counts.snow * 3)
    for (let index = 0; index < counts.snow; index += 1) {
      snowPositions[index * 3] = (Math.random() * 2 - 1) * SPAWN_RADIUS
      snowPositions[index * 3 + 1] = Math.random() * SPAWN_HEIGHT
      snowPositions[index * 3 + 2] = (Math.random() * 2 - 1) * SPAWN_RADIUS
      snowSeed[index * 3] = Math.random()
      snowSeed[index * 3 + 1] = Math.random()
      snowSeed[index * 3 + 2] = 0.5 + Math.random()
    }
    snowGeometry.setAttribute('position', new BufferAttribute(snowPositions, 3))
    snowGeometry.setAttribute('aSeed', new BufferAttribute(snowSeed, 3))
    const snowMaterial = new ShaderMaterial({
      vertexShader: snowVert,
      fragmentShader: snowFrag,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uWind: { value: new Vector3() },
        uGravity: { value: 6.5 },
        uSpawnHeight: { value: SPAWN_HEIGHT },
        uSpawnRadius: { value: SPAWN_RADIUS },
        uFlutterAmp: { value: 2.4 },
        uPointSize: { value: 3.4 },
        uPixelRatio: { value: 1 },
        uSpeed: { value: 0 },
        uCamera: { value: new Vector3() },
        uOpacity: { value: 0.9 },
        uColor: { value: new Color(0.95, 0.97, 1) }
      },
      transparent: true,
      depthWrite: false
    })
    this.snow = new Points(snowGeometry, snowMaterial)
    this.snow.frustumCulled = false

    // --- dust -------------------------------------------------------------
    const dustGeometry = new BufferGeometry()
    const dustPositions = new Float32Array(counts.dust * 3)
    const dustSeed = new Float32Array(counts.dust)
    for (let index = 0; index < counts.dust; index += 1) {
      dustPositions[index * 3] = (Math.random() * 2 - 1) * 40
      dustPositions[index * 3 + 1] = Math.random() * 15
      dustPositions[index * 3 + 2] = (Math.random() * 2 - 1) * 40
      dustSeed[index] = Math.random()
    }
    dustGeometry.setAttribute('position', new BufferAttribute(dustPositions, 3))
    dustGeometry.setAttribute('aSeed', new BufferAttribute(dustSeed, 1))
    const dustMaterial = new ShaderMaterial({
      vertexShader: dustVert,
      fragmentShader: dustFrag,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: new Vector3() },
        uPointSize: { value: 3 },
        uPixelRatio: { value: 1 },
        uCamera: { value: new Vector3() },
        uRadius: { value: 40 },
        uHeight: { value: 15 },
        uSpeed: { value: 0 },
        uOpacity: { value: 0.75 },
        uDustColor: { value: new Color(0.85, 0.68, 0.42) }
      },
      transparent: true,
      depthWrite: false
    })
    this.dust = new Points(dustGeometry, dustMaterial)
    this.dust.frustumCulled = false

    // --- lightning bolts --------------------------------------------------
    // Preallocated pool of three bolts. Each bolt is a group of two indexed
    // triangle strips written in world space -- a white core ribbon and a
    // 2.6x wider cool-blue glow ribbon sharing the same topology -- so the
    // bolt has real width on every driver. Only the position buffers are
    // rewritten per strike; every buffer, mesh and material exists from the
    // start and stays invisible while idle.
    const boltIndex = buildBoltIndex()
    for (let slot = 0; slot < BOLT_COUNT; slot += 1) {
      const coreMaterial = new MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide
      })
      const glowMaterial = new MeshBasicMaterial({
        color: '#bfdbfe',
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide
      })

      const corePositions = new BufferAttribute(new Float32Array(BOLT_VERTICES * 3), 3)
      corePositions.setUsage(DynamicDrawUsage)
      const coreGeometry = new BufferGeometry()
      coreGeometry.setAttribute('position', corePositions)
      coreGeometry.setIndex(boltIndex)

      const glowPositions = new BufferAttribute(new Float32Array(BOLT_VERTICES * 3), 3)
      glowPositions.setUsage(DynamicDrawUsage)
      const glowGeometry = new BufferGeometry()
      glowGeometry.setAttribute('position', glowPositions)
      glowGeometry.setIndex(boltIndex)

      const core = new Mesh(coreGeometry, coreMaterial)
      core.frustumCulled = false
      const glow = new Mesh(glowGeometry, glowMaterial)
      glow.frustumCulled = false

      const group = new Group()
      group.visible = false
      group.add(core, glow)
      this.group.add(group)
      this.bolts.push({
        group,
        corePositions,
        glowPositions,
        coreMaterial,
        glowMaterial,
        age: 0,
        active: false
      })
    }

    // --- rainbow ----------------------------------------------------------
    this.rainbow = new Mesh(
      new TorusGeometry(260, 26, 8, 40, Math.PI * 0.62),
      new MeshBasicMaterial({
        color: new Color(0.7, 0.85, 1),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: 2
      })
    )
    this.rainbow.rotation.z = Math.PI
    this.rainbow.position.set(0, -40, -900)
    this.rainbow.visible = false

    this.flashLight = new PointLight('#dbe8ff', 0, 2400, 2)
    this.flashLight.position.set(0, 260, -80)
    this.group.add(this.flashLight)

    this.telegraphLight = new PointLight('#dfeeff', 0, 2400, 2)
    this.telegraphLight.position.set(0, 260, -80)
    this.group.add(this.telegraphLight)

    this.group.add(this.rain, this.snow, this.dust, this.rainbow)
    this.scene.add(this.group)
  }

  update(dt: number, time: number, weather: WeatherParams, camera: Camera, pixelRatio: number, forwardSpeed: number): void {
    this.cameraPos.copy(camera.position)
    this.cameraMatrix.copy(camera.matrixWorld)
    this.cameraRight.setFromMatrixColumn(camera.matrixWorld, 0)
    this.cameraUp.setFromMatrixColumn(camera.matrixWorld, 1)

    const windX = Math.sin(time * 0.21) * 3.2 * weather.wind
    const windZ = Math.cos(time * 0.17) * 2.6 * weather.wind - forwardSpeed * 0.55
    const wind = this.wind.set(windX, 0, windZ)

    const rainUniforms = (this.rain.material as ShaderMaterial).uniforms
    rainUniforms.uTime.value = time
    rainUniforms.uIntensity.value = weather.rain
    rainUniforms.uWind.value.copy(wind)
    rainUniforms.uCamera.value.copy(this.cameraPos)
    rainUniforms.uRight.value.copy(this.cameraRight)
    rainUniforms.uUp.value.copy(this.cameraUp)
    this.rain.visible = weather.rain > 0.01

    const snowUniforms = (this.snow.material as ShaderMaterial).uniforms
    snowUniforms.uTime.value = time
    snowUniforms.uIntensity.value = weather.snow
    snowUniforms.uWind.value.copy(wind)
    snowUniforms.uCamera.value.copy(this.cameraPos)
    snowUniforms.uPixelRatio.value = pixelRatio
    snowUniforms.uSpeed.value = forwardSpeed
    this.snow.visible = weather.snow > 0.01

    const dustUniforms = (this.dust.material as ShaderMaterial).uniforms
    dustUniforms.uTime.value = time
    dustUniforms.uWind.value.copy(wind)
    dustUniforms.uCamera.value.copy(this.cameraPos)
    dustUniforms.uPixelRatio.value = pixelRatio
    dustUniforms.uSpeed.value = forwardSpeed
    this.dust.visible = weather.dust > 0.01

    // Lightning: random strikes ahead of the balloon. A 1.5 s cool glow
    // telegraphs every bolt at the spot it will land, so the flash is never a
    // surprise the player had no chance to read.
    // ~4x rarer than the first pass: a storm now flashes every few seconds
    // instead of strobing, and only once the storm is actually established.
    if (this.telegraph > 0) {
      this.telegraph = Math.max(0, this.telegraph - dt)
      this.telegraphLight.position.copy(this.telegraphTarget)
      this.telegraphLight.intensity = (1 - this.telegraph / TELEGRAPH) * TELEGRAPH_INTENSITY
      if (this.telegraph === 0) {
        this.fireBolt(this.telegraphTarget)
        this.telegraphLight.intensity = 0
      }
    } else if (weather.lightning > 0.45 && Math.random() < dt * weather.lightning * 0.22) {
      this.beginTelegraph()
    }

    // Advance every live bolt through the double-flash table. Idle bolts are
    // hidden groups, so a quiet sky costs no bolt draw calls.
    let flash = 0
    for (const bolt of this.bolts) {
      if (!bolt.active) continue
      bolt.age += dt
      if (bolt.age >= BOLT_LIFE) {
        bolt.active = false
        bolt.group.visible = false
        bolt.coreMaterial.opacity = 0
        bolt.glowMaterial.opacity = 0
        continue
      }
      const level = boltFlicker(bolt.age)
      bolt.coreMaterial.opacity = level
      bolt.glowMaterial.opacity = level * BOLT_GLOW_OPACITY
      flash = Math.max(flash, level)
    }
    this.flashLight.intensity = flash * 900

    // Rainbow: fades in after the rain stops.
    const wantRainbow = weather.rain < 0.08 && weather.skyDarkness < 0.55 && weather.wetLens > 0.02 ? 1 : 0
    this.rainbowFade += (wantRainbow - this.rainbowFade) * Math.min(1, dt * 0.6)
    ;(this.rainbow.material as MeshBasicMaterial).opacity = this.rainbowFade * 0.35
    this.rainbow.visible = this.rainbowFade > 0.02
  }

  get flashLevel(): number {
    let age = Number.POSITIVE_INFINITY
    for (const bolt of this.bolts) {
      if (bolt.active) age = Math.min(age, bolt.age)
    }
    return age === Number.POSITIVE_INFINITY ? 0 : Math.max(0, 1 - age / FLASH_DECAY)
  }

  /** Camera micro-shake hook derived from the flash decay. */
  get shakeLevel(): number {
    return this.flashLevel * 0.6
  }

  /** 0..1 warning glow progress; 1 means the bolt lands on the next frame. */
  get telegraphLevel(): number {
    return this.telegraph <= 0 ? 0 : 1 - this.telegraph / TELEGRAPH
  }

  /** World-space point the next (or last) bolt is aimed at. */
  get strikeTarget(): Vector3 {
    return this.telegraphTarget
  }

  /** Sets the cloud base the next bolt drops from; null restores the default. */
  setStrikeOrigin(origin: Vector3 | null): void {
    if (origin === null) {
      this.hasStrikeOrigin = false
      return
    }
    this.strikeOrigin.copy(origin)
    this.hasStrikeOrigin = true
  }

  /** Fires a bolt immediately at the current telegraph target (QA hook). */
  strikeNow(): void {
    this.telegraph = 0
    this.telegraphLight.intensity = 0
    // A manual strike with no telegraph must still aim down the lane; firing
    // at the stale target put the channel 90 m from the camera and the glow
    // ribbon filled the screen.
    if (this.telegraphTarget.lengthSq() < 1) {
      this.cameraForward.setFromMatrixColumn(this.cameraMatrix, 2).normalize().negate()
      this.telegraphTarget.copy(this.cameraPos).addScaledVector(this.cameraForward, STRIKE_AHEAD)
    }
    this.fireBolt(this.telegraphTarget)
  }

  dispose(): void {
    this.scene.remove(this.group)
    this.group.traverse(object => {
      if (object instanceof Mesh || object instanceof Points) {
        object.geometry.dispose()
        const material = object.material
        if (Array.isArray(material)) material.forEach(entry => entry.dispose())
        else material.dispose()
      }
    })
  }

  /** Starts the warning glow in the player's lane, 420 m ahead. */
  private beginTelegraph(): void {
    this.cameraForward.setFromMatrixColumn(this.cameraMatrix, 2).normalize().negate()
    this.telegraphTarget.copy(this.cameraPos).addScaledVector(this.cameraForward, STRIKE_AHEAD)
    this.telegraphTarget.addScaledVector(this.cameraRight, (Math.random() * 2 - 1) * 90)
    this.telegraphLight.position.copy(this.telegraphTarget)
    this.telegraphLight.intensity = 0
    this.telegraph = TELEGRAPH
  }

  /**
   * Writes one bolt into the next pool slot: a 16-point main channel from the
   * cloud base to the target plus two 5-point branches. Every strike gets a
   * fresh random walk seeded once from Math.random(); only the position
   * buffers are touched.
   */
  private fireBolt(target: Vector3): void {
    const bolt = this.bolts[this.boltCursor]
    this.boltCursor = (this.boltCursor + 1) % BOLT_COUNT
    bolt.active = true
    bolt.age = 0
    bolt.group.visible = true

    const top = this.boltTop
    if (this.hasStrikeOrigin) top.copy(this.strikeOrigin)
    else top.set(target.x, target.y + BOLT_RISE, target.z)

    // View direction keeps every ribbon plane facing the camera.
    const view = this.boltView.copy(target).sub(this.cameraPos).normalize()

    let seed = (Math.random() * 4294967296) >>> 0
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }

    // Solid angle, not metres: a 16 m glow ribbon 90 m away covers half the
    // screen, so the glow narrows as the channel gets close to the eye.
    const eye = this.cameraPos.distanceTo(target)
    this.glowScale = Math.min(1, Math.max(0.28, eye / 420))

    const core = bolt.corePositions
    const glow = bolt.glowPositions
    const lateral = this.boltRight
    let vertex = 0

    // Ribbon plane = ribbon direction x view, so the strip always faces the
    // camera; the camera right axis covers a degenerate cross product.
    const setLateral = (dx: number, dy: number, dz: number): void => {
      lateral.set(dy * view.z - dz * view.y, dz * view.x - dx * view.z, dx * view.y - dy * view.x)
      if (lateral.lengthSq() < 1e-6) lateral.setFromMatrixColumn(this.cameraMatrix, 0)
      lateral.normalize()
    }

    const writePoint = (x: number, y: number, z: number, width: number): void => {
      const lx = lateral.x * width
      const ly = lateral.y * width
      const lz = lateral.z * width
      core.setXYZ(vertex, x + lx, y + ly, z + lz)
      core.setXYZ(vertex + 1, x - lx, y - ly, z - lz)
      const gs = BOLT_GLOW_SCALE * this.glowScale
      const gx = lx * gs
      const gy = ly * gs
      const gz = lz * gs
      glow.setXYZ(vertex, x + gx, y + gy, z + gz)
      glow.setXYZ(vertex + 1, x - gx, y - gy, z - gz)
      vertex += 2
    }

    // Main channel: random lateral walk, faded out towards the ground so the
    // last vertex lands exactly on the target.
    setLateral(target.x - top.x, target.y - top.y, target.z - top.z)
    let walkX = 0
    let walkZ = 0
    for (let index = 0; index < BOLT_MAIN; index += 1) {
      const t = index / (BOLT_MAIN - 1)
      if (index > 0) {
        const angle = random() * Math.PI * 2
        const magnitude = 8 + random() * 18
        walkX += Math.cos(angle) * magnitude
        walkZ += Math.sin(angle) * magnitude
      }
      const fade = 1 - t
      const x = top.x + (target.x - top.x) * t + walkX * fade
      const y = top.y + (target.y - top.y) * t
      const z = top.z + (target.z - top.z) * t + walkZ * fade
      this.mainPoints[index].set(x, y, z)
      writePoint(x, y, z, 3.2 + (0.5 - 3.2) * t)
    }

    // Two branches, mostly sideways and downward.
    for (const fraction of BRANCH_SPLITS) {
      const start = this.mainPoints[Math.round(fraction * (BOLT_MAIN - 1))]
      const angle = random() * Math.PI * 2
      const directionX = Math.cos(angle)
      const directionZ = Math.sin(angle)
      const reach = 90 + random() * 90
      const drop = 50 + random() * 80
      setLateral(directionX * reach, -drop, directionZ * reach)
      for (let index = 0; index < BOLT_BRANCH; index += 1) {
        const t = index / (BOLT_BRANCH - 1)
        const wave = Math.sin(Math.PI * t) * (random() * 2 - 1) * 14
        writePoint(
          start.x + directionX * reach * t - directionZ * wave,
          start.y - drop * t,
          start.z + directionZ * reach * t + directionX * wave,
          1.2 + (0.3 - 1.2) * t
        )
      }
    }

    core.needsUpdate = true
    glow.needsUpdate = true
  }
}

/** Index buffer for a 16-point main ribbon plus two 5-point branches. */
function buildBoltIndex(): number[] {
  const index: number[] = []
  let base = 0
  for (const count of [BOLT_MAIN, BOLT_BRANCH, BOLT_BRANCH]) {
    for (let segment = 0; segment < count - 1; segment += 1) {
      const a = base + segment * 2
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    base += count * 2
  }
  return index
}
