import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  type Camera
} from 'three'

/**
 * Thermal updraft columns rising out of the water and valleys.
 *
 * Each column is drawn as four open vertical ribbons, evenly spaced in yaw
 * around its axis, instead of a closed tube; the panels turn slowly so they
 * never sit edge-on for long, and their alpha dies at the strip edges, at both
 * ends of the column and wherever a panel faces the camera head-on. Every
 * ribbon is merged into a single geometry and every mote into a single
 * `Points`, so the whole field costs two draw calls. Column origins and heights
 * live in small per-column records; the vertex buffers are rewritten in place
 * each frame (a few thousand floats) and nothing is allocated after the
 * constructor.
 *
 * Columns only seed where the ground is low enough to read as a sunlit valley,
 * drift with the wind, and recycle to the far end of the band once the camera
 * has flown past them.
 */

const TAU = Math.PI * 2

/** Column spawn band, metres, relative to the camera. */
const BAND_NEAR = 120
const BAND_FAR = 600
const LATERAL_LIMIT = 150
/** Recycle limits: a column this close or this far is respawned. */
const RECYCLE_NEAR = 100
const RECYCLE_FAR = 700
/** Opacity ramps at both ends of the band, metres. */
const FADE_IN_START = 110
const FADE_IN_END = 240
const FADE_OUT_START = 540
const FADE_OUT_END = 690
/** A column only seeds over ground this close to the water line. */
const VALLEY_BAND = 40

const RINGS = 6
/** Vertical ribbon panels per column, evenly spaced in yaw. */
const STRIPS = 4
const MOTES_PER_COLUMN = 40
const SPAWN_ATTEMPTS = 6

const LAYOUT: Record<'high' | 'medium', { columns: number }> = {
  high: { columns: 8 },
  medium: { columns: 5 }
}

const BAND_VERTEX = /* glsl */ `
  attribute float aSide;
  attribute float aT;
  attribute float aYaw;
  attribute float aSeed;
  attribute float aFade;
  varying float vSide;
  varying float vT;
  varying float vSeed;
  varying float vFade;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    vSide = aSide;
    vT = aT;
    vSeed = aSeed;
    vFade = aFade;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    // Each strip is a flat vertical panel, so its world normal is fully
    // described by the yaw the CPU wrote for this frame.
    vNormal = normalize(mat3(modelMatrix) * vec3(cos(aYaw), 0.0, sin(aYaw)));
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const BAND_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying float vSide;
  varying float vT;
  varying float vSeed;
  varying float vFade;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    if (vFade < 0.01) discard;
    float seed = vSeed * 6.2831853;
    // Rising bands: two sine trains at different speeds read as shimmering
    // updraft rather than a solid wall.
    float band = sin(vT * 17.0 - uTime * (1.5 + vSeed * 1.3) + vSide * 1.9 + seed);
    float cross = sin(vT * 6.0 + uTime * (0.6 + vSeed * 0.7) - vSide * 2.4 - seed * 1.3);
    float shimmer = clamp(0.5 + band * 0.3 + cross * 0.2, 0.0, 1.0);

    // Open ribbon: dead at both strip edges, dead at both ends of the column.
    float edge = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
    float ends = smoothstep(0.0, 0.16, vT) * (1.0 - smoothstep(0.78, 1.0, vT));

    // Fresnel against the strip normal: face-on panels dissolve, only the
    // grazing panels glow, so no cylinder wall ever reads as a hard surface.
    vec3 normal = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - abs(dot(normal, view)), 2.0);

    float base = mix(0.03, 0.09, shimmer);
    float alpha = base * edge * ends * fresnel * uIntensity * vFade;
    if (alpha < 0.0015) discard;
    gl_FragColor = vec4(uColor * (0.75 + shimmer * 0.5), alpha);
  }
`

const MOTE_VERTEX = /* glsl */ `
  uniform float uTime;
  attribute float aSeed;
  attribute float aFade;
  varying float vAlpha;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dist = max(30.0, -mv.z);
    gl_PointSize = clamp((1.8 + aSeed * 3.2) * (230.0 / dist), 1.5, 6.5);
    vAlpha = aFade * (0.6 + 0.4 * sin(uTime * (1.1 + aSeed * 1.9) + aSeed * 47.0));
  }
`

const MOTE_FRAGMENT = /* glsl */ `
  uniform float uIntensity;
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    vec2 offset = gl_PointCoord - 0.5;
    float radius = dot(offset, offset) * 4.0;
    if (radius > 1.0) discard;
    float falloff = 1.0 - radius;
    gl_FragColor = vec4(uColor, falloff * falloff * vAlpha * uIntensity * 0.7);
  }
`

interface ThermalColumn {
  x: number
  z: number
  /** Base height of the ribbon, metres. */
  ground: number
  height: number
  radius: number
  seed: number
  /** Per-frame opacity multiplier from the band edges, 0..1. */
  fade: number
  alive: boolean
  /** Seconds until placement is retried after a failed ground test. */
  retry: number
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

export class Thermals {
  readonly group = new Group()

  private readonly columns: ThermalColumn[] = []

  private readonly bandGeometry: BufferGeometry
  private readonly bandMaterial: ShaderMaterial
  private readonly bandMesh: Mesh
  private readonly bandPositions: Float32Array
  private readonly bandFade: Float32Array
  private readonly bandYaw: Float32Array
  private readonly bandPositionAttribute: BufferAttribute
  private readonly bandFadeAttribute: BufferAttribute
  private readonly bandYawAttribute: BufferAttribute

  private readonly moteGeometry: BufferGeometry
  private readonly moteMaterial: ShaderMaterial
  private readonly motePoints: Points
  private readonly motePositions: Float32Array
  private readonly moteFade: Float32Array
  private readonly motePositionAttribute: BufferAttribute
  private readonly moteFadeAttribute: BufferAttribute
  /** Static per-mote orbit data: angle, radius fraction, base height, speed. */
  private readonly moteAngle: Float32Array
  private readonly moteRadius: Float32Array
  private readonly moteBase: Float32Array
  private readonly moteSpeed: Float32Array

  constructor(tier: 'high' | 'medium') {
    const layout = LAYOUT[tier]

    for (let index = 0; index < layout.columns; index += 1) {
      this.columns.push({
        x: 0,
        z: 0,
        ground: 0,
        height: 160,
        radius: 22,
        seed: Math.random(),
        fade: 0,
        alive: false,
        retry: 0
      })
    }

    // --- ribbons ----------------------------------------------------------
    const rings = RINGS + 1
    /** Two vertices (left/right edge) per ring, per strip. */
    const vertices = layout.columns * STRIPS * rings * 2
    this.bandPositions = new Float32Array(vertices * 3)
    this.bandFade = new Float32Array(vertices)
    this.bandYaw = new Float32Array(vertices)
    const bandSide = new Float32Array(vertices)
    const bandT = new Float32Array(vertices)
    const bandSeed = new Float32Array(vertices)
    const indices: number[] = []
    const stripStride = rings * 2

    for (let column = 0; column < layout.columns; column += 1) {
      const seed = this.columns[column].seed
      const columnBase = column * STRIPS * stripStride
      for (let strip = 0; strip < STRIPS; strip += 1) {
        const stripBase = columnBase + strip * stripStride
        for (let ring = 0; ring < rings; ring += 1) {
          const vertex = stripBase + ring * 2
          bandSide[vertex] = -1
          bandSide[vertex + 1] = 1
          bandT[vertex] = ring / RINGS
          bandT[vertex + 1] = ring / RINGS
          bandSeed[vertex] = seed
          bandSeed[vertex + 1] = seed
        }
        for (let ring = 0; ring < RINGS; ring += 1) {
          const a = stripBase + ring * 2
          const b = a + 1
          const c = a + 2
          const d = a + 3
          indices.push(a, c, b, b, c, d)
        }
      }
    }

    this.bandGeometry = new BufferGeometry()
    this.bandPositionAttribute = new BufferAttribute(this.bandPositions, 3)
    this.bandPositionAttribute.setUsage(DynamicDrawUsage)
    this.bandFadeAttribute = new BufferAttribute(this.bandFade, 1)
    this.bandFadeAttribute.setUsage(DynamicDrawUsage)
    this.bandYawAttribute = new BufferAttribute(this.bandYaw, 1)
    this.bandYawAttribute.setUsage(DynamicDrawUsage)
    this.bandGeometry.setAttribute('position', this.bandPositionAttribute)
    this.bandGeometry.setAttribute('aSide', new BufferAttribute(bandSide, 1))
    this.bandGeometry.setAttribute('aT', new BufferAttribute(bandT, 1))
    this.bandGeometry.setAttribute('aYaw', this.bandYawAttribute)
    this.bandGeometry.setAttribute('aSeed', new BufferAttribute(bandSeed, 1))
    this.bandGeometry.setAttribute('aFade', this.bandFadeAttribute)
    this.bandGeometry.setIndex(indices)

    this.bandMaterial = new ShaderMaterial({
      vertexShader: BAND_VERTEX,
      fragmentShader: BAND_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uColor: { value: new Color('#c9e2f6') }
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide
    })
    this.bandMesh = new Mesh(this.bandGeometry, this.bandMaterial)
    this.bandMesh.name = 'thermal-bands'
    this.bandMesh.frustumCulled = false

    // --- motes ------------------------------------------------------------
    const moteCount = layout.columns * MOTES_PER_COLUMN
    this.motePositions = new Float32Array(moteCount * 3)
    this.moteFade = new Float32Array(moteCount)
    this.moteAngle = new Float32Array(moteCount)
    this.moteRadius = new Float32Array(moteCount)
    this.moteBase = new Float32Array(moteCount)
    this.moteSpeed = new Float32Array(moteCount)
    const moteSeed = new Float32Array(moteCount)
    for (let index = 0; index < moteCount; index += 1) {
      this.moteAngle[index] = Math.random() * TAU
      this.moteRadius[index] = Math.random()
      this.moteBase[index] = Math.random()
      this.moteSpeed[index] = 0.055 + Math.random() * 0.055
      moteSeed[index] = Math.random()
    }

    this.moteGeometry = new BufferGeometry()
    this.motePositionAttribute = new BufferAttribute(this.motePositions, 3)
    this.motePositionAttribute.setUsage(DynamicDrawUsage)
    this.moteFadeAttribute = new BufferAttribute(this.moteFade, 1)
    this.moteFadeAttribute.setUsage(DynamicDrawUsage)
    this.moteGeometry.setAttribute('position', this.motePositionAttribute)
    this.moteGeometry.setAttribute('aSeed', new BufferAttribute(moteSeed, 1))
    this.moteGeometry.setAttribute('aFade', this.moteFadeAttribute)

    this.moteMaterial = new ShaderMaterial({
      vertexShader: MOTE_VERTEX,
      fragmentShader: MOTE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uColor: { value: new Color('#ffe9c2') }
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending
    })
    this.motePoints = new Points(this.moteGeometry, this.moteMaterial)
    this.motePoints.name = 'thermal-motes'
    this.motePoints.frustumCulled = false

    this.group.name = 'thermals'
    this.group.add(this.bandMesh, this.motePoints)
  }

  /**
   * @param intensity 0..1 thermal activity; 0 hides the whole field, which is
   * what the caller passes for storm weather.
   */
  update(
    dt: number,
    elapsed: number,
    camera: Camera,
    _worldZ: number,
    sampleGround: (x: number, z: number) => number,
    seaLevel: number,
    intensity: number
  ): void {
    const amount = Math.max(0, Math.min(1, intensity))
    const visible = amount > 0.01
    this.bandMesh.visible = visible
    this.motePoints.visible = visible
    if (!visible) return

    const cameraZ = camera.position.z
    // The same slow breeze the precipitation shader sees, plus a light mean
    // drift so the columns visibly travel downwind.
    const windX = Math.sin(elapsed * 0.21) * 3.2 + 2

    for (let index = 0; index < this.columns.length; index += 1) {
      const column = this.columns[index]
      if (column.alive) {
        column.x += windX * dt
        const depth = cameraZ - column.z
        if (depth < RECYCLE_NEAR || depth > RECYCLE_FAR) column.alive = false
      }
      if (!column.alive) {
        column.retry -= dt
        if (column.retry > 0 || !this.place(column, cameraZ, sampleGround, seaLevel)) {
          if (column.retry <= 0) column.retry = 0.4 + Math.random() * 0.8
          column.fade = 0
          continue
        }
      }
      const depth = cameraZ - column.z
      column.fade = Math.min(
        smoothstep(FADE_IN_START, FADE_IN_END, depth),
        1 - smoothstep(FADE_OUT_START, FADE_OUT_END, depth)
      )
    }

    this.writeBands(elapsed)
    this.writeMotes(elapsed)
    this.bandMaterial.uniforms.uTime.value = elapsed
    this.bandMaterial.uniforms.uIntensity.value = amount
    this.moteMaterial.uniforms.uTime.value = elapsed
    this.moteMaterial.uniforms.uIntensity.value = amount
  }

  /**
   * Column strength under a point, 0..1.
   * The flight model adds lift while this is above zero; `submerged` columns
   * report through their full height so an updraft carries you upward.
   */
  liftAt(x: number, z: number, altitude: number): number {
    let best = 0
    for (const column of this.columns) {
      if (!column.alive) continue
      const dx = x - column.x
      const dz = z - column.z
      const radius = column.radius * 1.25
      if (dx * dx + dz * dz > radius * radius) continue
      if (altitude < column.ground - 4 || altitude > column.ground + column.height + 20) continue
      const radial = 1 - Math.sqrt(dx * dx + dz * dz) / radius
      best = Math.max(best, radial * column.fade)
    }
    return best
  }

  /** Picks a new low-ground spot in the band ahead of the camera. */
  private place(
    column: ThermalColumn,
    cameraZ: number,
    sampleGround: (x: number, z: number) => number,
    seaLevel: number
  ): boolean {
    for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt += 1) {
      const x = (Math.random() * 2 - 1) * LATERAL_LIMIT
      const z = cameraZ - BAND_NEAR - Math.random() * (BAND_FAR - BAND_NEAR)
      const ground = sampleGround(x, z)
      if (!(ground < seaLevel + VALLEY_BAND)) continue
      column.x = x
      column.z = z
      column.ground = Math.max(ground, seaLevel)
      column.height = 140 + Math.random() * 80
      column.radius = 14 + Math.random() * 14
      column.alive = true
      column.retry = 0
      return true
    }
    column.alive = false
    return false
  }

  /** Rewrites all ribbon vertices; no allocations. */
  private writeBands(elapsed: number): void {
    const positions = this.bandPositions
    const fade = this.bandFade
    const yaws = this.bandYaw
    const rings = RINGS + 1
    const stripStride = rings * 2
    const stride = STRIPS * stripStride

    for (let index = 0; index < this.columns.length; index += 1) {
      const column = this.columns[index]
      const base = index * stride
      if (!column.alive) {
        for (let vertex = base; vertex < base + stride; vertex += 1) fade[vertex] = 0
        continue
      }

      const phase = column.seed * TAU
      // Panels turn slowly around the axis, nudged by the same slow sway so a
      // strip never stays edge-on (invisible) for long.
      const spin = phase + elapsed * 0.2 + Math.sin(elapsed * 0.3 + phase) * 0.4
      for (let strip = 0; strip < STRIPS; strip += 1) {
        const stripBase = base + strip * stripStride
        const stripYaw = spin + (strip / STRIPS) * TAU
        for (let ring = 0; ring < rings; ring += 1) {
          const t = ring / RINGS
          // The upper rings twist further, so the column reads as a turning
          // updraft rather than four fixed cards.
          const yaw = stripYaw + Math.sin(elapsed * 0.19 + phase + t * 2.2) * (0.18 + 0.3 * t)
          const nx = Math.cos(yaw)
          const nz = Math.sin(yaw)
          const radius = column.radius * (0.55 + 0.5 * t)
          // The whole column leans and sways more towards the top.
          const swayX = Math.sin(elapsed * 0.45 + phase + t * 4) * (1.5 + 5 * t)
          const swayZ = Math.cos(elapsed * 0.37 + phase * 0.6 + t * 3) * (1 + 3.5 * t)
          // Flat panel hugging the column wall: centre on the normal, width
          // along the tangent, a little narrower than the wall so the four
          // ribbons stay visibly open.
          const spine = radius * 0.78
          const half = radius * 0.72
          const cx = column.x + swayX + nx * spine
          const cz = column.z + swayZ + nz * spine
          const y = column.ground + column.height * t

          let offset = (stripBase + ring * 2) * 3
          positions[offset] = cx + nz * half
          positions[offset + 1] = y
          positions[offset + 2] = cz - nx * half
          yaws[stripBase + ring * 2] = yaw
          fade[stripBase + ring * 2] = column.fade

          offset += 3
          positions[offset] = cx - nz * half
          positions[offset + 1] = y
          positions[offset + 2] = cz + nx * half
          yaws[stripBase + ring * 2 + 1] = yaw
          fade[stripBase + ring * 2 + 1] = column.fade
        }
      }
    }

    this.bandPositionAttribute.needsUpdate = true
    this.bandFadeAttribute.needsUpdate = true
    this.bandYawAttribute.needsUpdate = true
  }

  /** Rewrites all mote positions; no allocations. */
  private writeMotes(elapsed: number): void {
    const positions = this.motePositions
    const fade = this.moteFade

    for (let columnIndex = 0; columnIndex < this.columns.length; columnIndex += 1) {
      const column = this.columns[columnIndex]
      const base = columnIndex * MOTES_PER_COLUMN
      if (!column.alive) {
        for (let index = base; index < base + MOTES_PER_COLUMN; index += 1) fade[index] = 0
        continue
      }

      const phase = column.seed * TAU
      for (let index = base; index < base + MOTES_PER_COLUMN; index += 1) {
        const t = (this.moteBase[index] + elapsed * this.moteSpeed[index]) % 1
        // Rising motes spiral gently inward while following the column sway.
        const angle = this.moteAngle[index] + elapsed * 0.4 + t * 3.4 + phase
        const radius = column.radius * (0.16 + 0.7 * this.moteRadius[index]) * (1 - 0.45 * t)
        const swayX = Math.sin(elapsed * 0.45 + phase + t * 4) * (1.5 + 5 * t)
        const swayZ = Math.cos(elapsed * 0.37 + phase * 0.6 + t * 3) * (1 + 3.5 * t)
        const offset = index * 3
        positions[offset] = column.x + swayX + Math.cos(angle) * radius
        positions[offset + 1] = column.ground + t * column.height
        positions[offset + 2] = column.z + swayZ + Math.sin(angle) * radius
        fade[index] = column.fade
      }
    }

    this.motePositionAttribute.needsUpdate = true
    this.moteFadeAttribute.needsUpdate = true
  }

  dispose(): void {
    this.group.clear()
    this.bandGeometry.dispose()
    this.bandMaterial.dispose()
    this.moteGeometry.dispose()
    this.moteMaterial.dispose()
  }
}
