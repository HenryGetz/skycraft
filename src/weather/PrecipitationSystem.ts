import {
  AdditiveBlending,
  Matrix4,
  BufferAttribute,
  DoubleSide,
  BufferGeometry,
  Color,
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
  private readonly bolt: Mesh
  private readonly boltGeometry = new BufferGeometry()

  private readonly flashLight: PointLight
  private readonly telegraphLight: PointLight
  private flash = 0
  private boltTimer = 0
  private rainbowFade = 0
  /** Seconds left on the current warning glow; 0 when no strike is brewing. */
  private telegraph = 0
  private telegraphArmed = false
  private readonly telegraphTarget = new Vector3()
  private readonly cameraRight = new Vector3()
  private readonly cameraMatrix = new Matrix4()
  private readonly cameraUp = new Vector3()
  private readonly cameraPos = new Vector3()
  private readonly cameraForward = new Vector3()
  private readonly wind = new Vector3()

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
      depthWrite: false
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

    // --- lightning bolt ---------------------------------------------------
    // Lightning bolt: a camera-facing ribbon with two short branches, built as
    // indexed triangles so it has real width on every driver.
    const boltVertices = new Float32Array(BOLT_POINTS * 2 * 3)
    this.boltGeometry.setAttribute('position', new BufferAttribute(boltVertices, 3))
    this.boltGeometry.setIndex(boltIndex())
    this.bolt = new Mesh(
      this.boltGeometry,
      new MeshBasicMaterial({
        color: new Color(0.9, 0.95, 1),
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide
      })
    )
    this.bolt.frustumCulled = false
    this.bolt.visible = false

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

    this.group.add(this.rain, this.snow, this.dust, this.bolt, this.rainbow)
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
    this.flash = Math.max(0, this.flash - dt * 3.2)
    // ~4x rarer than the first pass: a storm now flashes every few seconds
    // instead of strobing, and only once the storm is actually established.
    if (this.telegraph > 0) {
      this.telegraph = Math.max(0, this.telegraph - dt)
      this.telegraphLight.position.copy(this.telegraphTarget)
      this.telegraphLight.intensity = (1 - this.telegraph / TELEGRAPH) * TELEGRAPH_INTENSITY
      if (this.telegraph === 0) {
        this.strike()
        this.telegraphLight.intensity = 0
      }
    } else if (weather.lightning > 0.45 && Math.random() < dt * weather.lightning * 0.22) {
      this.beginTelegraph()
    }
    this.boltTimer = Math.max(0, this.boltTimer - dt)
    this.bolt.visible = this.boltTimer > 0
    const boltMaterial = this.bolt.material as MeshBasicMaterial
    boltMaterial.opacity = Math.min(1, this.boltTimer * 12)
    this.flashLight.intensity = this.flash * 900

    // Rainbow: fades in after the rain stops.
    const wantRainbow = weather.rain < 0.08 && weather.skyDarkness < 0.55 && weather.wetLens > 0.02 ? 1 : 0
    this.rainbowFade += (wantRainbow - this.rainbowFade) * Math.min(1, dt * 0.6)
    ;(this.rainbow.material as MeshBasicMaterial).opacity = this.rainbowFade * 0.35
    this.rainbow.visible = this.rainbowFade > 0.02
  }

  get flashLevel(): number {
    return this.flash
  }

  /** 0..1 warning glow progress; 1 means the bolt lands on the next frame. */
  get telegraphLevel(): number {
    return this.telegraph <= 0 ? 0 : 1 - this.telegraph / TELEGRAPH
  }

  /** World-space point the next (or last) bolt is aimed at. */
  get strikeTarget(): Vector3 {
    return this.telegraphTarget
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
    this.telegraphArmed = true
    this.telegraph = TELEGRAPH
  }

  private strike(): void {
    this.flash = 1
    this.boltTimer = 0.22
    const positions = this.boltGeometry.getAttribute('position') as BufferAttribute

    const right = new Vector3().setFromMatrixColumn(this.cameraMatrix, 0).normalize()
    const anchor = this.telegraphArmed ? this.telegraphTarget.clone() : this.cameraPos.clone()
    if (!this.telegraphArmed) {
      // Fallback for a strike with no warning: aim down the real view axis.
      this.cameraForward.setFromMatrixColumn(this.cameraMatrix, 2).normalize().negate()
      anchor.addScaledVector(this.cameraForward, 460)
      anchor.x += (Math.random() * 2 - 1) * 300
      anchor.z += (Math.random() * 2 - 1) * 300
    }
    this.telegraphArmed = false
    const top = anchor.clone().add(new Vector3(0, 520, 0))
    const jitter = Math.random() * Math.PI * 2

    let vertex = 0
    const writeRibbon = (from: Vector3, to: Vector3, startWidth: number, count: number, seed: number): void => {
      for (let index = 0; index < count; index += 1) {
        const t = index / (count - 1)
        const point = from.clone().lerp(to, t)
        const wobble = 1 - t
        point.x += Math.sin(t * (9 + seed) + jitter + seed) * 30 * wobble
        point.z += Math.cos(t * (7 + seed) + jitter * 1.7) * 24 * wobble
        const width = startWidth * (1 - 0.75 * t)
        positions.setXYZ(vertex, point.x + right.x * width, point.y + right.y * width, point.z + right.z * width)
        positions.setXYZ(vertex + 1, point.x - right.x * width, point.y - right.y * width, point.z - right.z * width)
        vertex += 2
      }
    }

    writeRibbon(top, anchor, 2.6, 16, 0)
    // Two branches leaving the main channel about a third and a half down.
    const branchA = top.clone().lerp(anchor, 0.34)
    const branchB = top.clone().lerp(anchor, 0.55)
    const branchTargetA = branchA.clone().add(new Vector3((Math.random() * 2 - 1) * 120, -170, (Math.random() * 2 - 1) * 90))
    const branchTargetB = branchB.clone().add(new Vector3((Math.random() * 2 - 1) * 100, -130, (Math.random() * 2 - 1) * 80))
    writeRibbon(branchA, branchTargetA, 1.1, 5, 3)
    writeRibbon(branchB, branchTargetB, 0.9, 5, 7)

    positions.needsUpdate = true
  }
}

const BOLT_MAIN = 16
const BOLT_BRANCH = 5
const BOLT_POINTS = BOLT_MAIN + BOLT_BRANCH * 2

/** Index buffer for a 16-point main ribbon plus two 5-point branches. */
function boltIndex(): number[] {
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
