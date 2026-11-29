import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  Points,
  ShaderMaterial,
  Vector2
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Compact hot-air balloon: envelope, cream gores, basket, ropes, burner flame
 * and the warm mouth rim that reads the burner state.
 */
const ENVELOPE = [
  [0, 10.4],
  [1.5, 10.05],
  [3.5, 9.4],
  [5.3, 8.2],
  [6.4, 6.5],
  [6.9, 4.4],
  [6.8, 2.2],
  [6.1, 0.2],
  [4.8, -1.6],
  [3.1, -3.1],
  [1.9, -4.1],
  [1.35, -4.7],
  [0.7, -5.0],
  [0, -5.1]
].map(([x, y]) => new Vector2(x, y))

const SMOKE_COUNT = 72

const SMOKE_VERTEX = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * (26.0 / max(2.0, -mv.z)), 1.0, 14.0);
  }
`

const SMOKE_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5 || vAlpha < 0.004) discard;
    gl_FragColor = vec4(0.13, 0.12, 0.12, smoothstep(0.5, 0.12, d) * vAlpha * 0.55);
  }
`

const NECK = -4.6
const BASKET_TOP = -5.0
const BASKET_BOTTOM = -6.6

// Geometry is authored at 2.1 m and stretched by the throttle curve in
// update(), so the lit outer plume tops out at 3.36 m over the basket rim.
const FLAME_HEIGHT = 2.1
const FLAME_RADIUS = 0.55
const CORE_HEIGHT = FLAME_HEIGHT * 0.55
const CORE_RADIUS = 0.3
const FLAME_BASE = BASKET_TOP + 0.15

interface FlameLayer {
  mesh: Mesh
  /** Flicker phase offset so the layers never pulse in lockstep. */
  phase: number
}

/**
 * Smooth teardrop: widest at 25% of the height, narrowing to a point at the
 * tip. LatheGeometry spins it about Y, so x is radius and y is height.
 */
function teardrop(height: number, radius: number): Vector2[] {
  const samples = 24
  const profile: Vector2[] = []
  for (let index = 0; index <= samples; index += 1) {
    const t = index / samples
    profile.push(new Vector2(radius * Math.pow(Math.sin(Math.PI * Math.sqrt(t)), 1.25), height * t))
  }
  return profile
}

/** One additive shell, base-anchored at y=0 so scaling stretches it upward. */
function makeFlameLayer(
  color: string,
  height: number,
  radius: number,
  opacity: number,
  phase: number
): FlameLayer {
  const mesh = new Mesh(
    new LatheGeometry(teardrop(height, radius), 18),
    new MeshBasicMaterial({
      color: new Color(color),
      transparent: true,
      opacity,
      blending: AdditiveBlending,
      depthWrite: false
    })
  )
  return { mesh, phase }
}

export class BalloonMesh {
  readonly group = new Group()
  private readonly baseColor = new Color('#d1503a')
  private readonly envelopeMaterial = new MeshStandardMaterial({
    color: new Color('#d1503a'),
    emissive: new Color('#6b2415'),
    emissiveIntensity: 0.22,
    side: 2,
    roughness: 0.92,
    metalness: 0.02
  })

  private readonly flame = new Group()
  private readonly flameLayers: FlameLayer[] = [
    makeFlameLayer('#f97316', FLAME_HEIGHT, FLAME_RADIUS, 0.55, 0),
    makeFlameLayer('#fef08a', CORE_HEIGHT, CORE_RADIUS, 0.85, 1.7)
  ]
  private readonly light = new PointLight('#ffb066', 0, 60, 2)
  /** Warm inner band inside the mouth, just under the neck radius. */
  private readonly rim = new Mesh(
    new CylinderGeometry(1.3, 1.2, 1.4, 20, 1, true),
    new MeshBasicMaterial({
      color: new Color('#ff9a4a'),
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide
    })
  )

  // --- diegetic damage: trailing smoke, ice sheen ------------------------
  private readonly smokeGeometry = new BufferGeometry()
  private readonly smokePositions = new Float32Array(SMOKE_COUNT * 3)
  private readonly smokeAlphas = new Float32Array(SMOKE_COUNT)
  private readonly smokeSizes = new Float32Array(SMOKE_COUNT)
  private readonly smokeLife = new Float32Array(SMOKE_COUNT)
  private readonly smokeRise = new Float32Array(SMOKE_COUNT)
  private smokeSpawn = 0
  private smoked = false

  private readonly iceShell = new Mesh(
    new LatheGeometry(ENVELOPE, 32),
    new MeshStandardMaterial({
      color: new Color('#dce8f5'),
      roughness: 0.42,
      metalness: 0.06,
      transparent: true,
      opacity: 0,
      depthWrite: false
    })
  )

  constructor() {
    this.group.add(new Mesh(new LatheGeometry(ENVELOPE, 48), this.envelopeMaterial))

    this.iceShell.scale.setScalar(1.012)
    this.iceShell.visible = false
    this.group.add(this.iceShell)

    this.smokeGeometry.setAttribute('position', new BufferAttribute(this.smokePositions, 3))
    this.smokeGeometry.setAttribute('aAlpha', new BufferAttribute(this.smokeAlphas, 1))
    this.smokeGeometry.setAttribute('aSize', new BufferAttribute(this.smokeSizes, 1))
    const smoke = new Points(
      this.smokeGeometry,
      new ShaderMaterial({
        vertexShader: SMOKE_VERTEX,
        fragmentShader: SMOKE_FRAGMENT,
        transparent: true,
        depthWrite: false
      })
    )
    smoke.frustumCulled = false
    smoke.renderOrder = 2
    for (let index = 0; index < SMOKE_COUNT; index += 1) this.smokePositions[index * 3 + 1] = -9000
    this.group.add(smoke)

    const gore = new Mesh(
      new LatheGeometry(ENVELOPE, 16, Math.PI * 0.18, Math.PI * 0.2),
      new MeshStandardMaterial({ color: new Color('#f4e8d2'), side: 2, roughness: 0.9 })
    )
    this.group.add(gore)

    // Basket body plus the four suspension ropes welded into one mesh: the
    // rig is five parts but one draw call.
    const basketHeight = BASKET_TOP - BASKET_BOTTOM
    const basketGeometry = new CylinderGeometry(1.5, 1.2, basketHeight, 12)
    const ropeLength = Math.abs(NECK - BASKET_TOP)
    const parts: BufferGeometry[] = []
    const bakeColor = (geometry: BufferGeometry, hex: string): BufferGeometry => {
      const color = new Color(hex)
      const count = geometry.getAttribute('position').count
      const colors = new Float32Array(count * 3)
      for (let index = 0; index < count; index += 1) {
        colors[index * 3] = color.r
        colors[index * 3 + 1] = color.g
        colors[index * 3 + 2] = color.b
      }
      geometry.setAttribute('color', new BufferAttribute(colors, 3))
      return geometry
    }
    const basketPart = bakeColor(basketGeometry, '#7a5334')
    basketPart.translate(0, (BASKET_TOP + BASKET_BOTTOM) / 2, 0)
    parts.push(basketPart)
    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * Math.PI * 2 + Math.PI / 4
      const rope = bakeColor(new CylinderGeometry(0.06, 0.06, ropeLength, 4), '#2b2620')
      rope.translate(Math.cos(angle) * 1.2, (NECK + BASKET_TOP) / 2, Math.sin(angle) * 1.2)
      parts.push(rope)
    }
    const rig = mergeGeometries(parts, false)
    for (const part of parts) part.dispose()
    const basket = new Mesh(
      rig,
      new MeshStandardMaterial({ vertexColors: true, roughness: 1 })
    )
    this.group.add(basket)

    for (const layer of this.flameLayers) {
      layer.mesh.position.y = FLAME_BASE
      this.flame.add(layer.mesh)
    }
    // Bottom of the rim at NECK - 0.15, so the lower band shows past the
    // mouth flare while the top stays tucked inside the envelope.
    this.rim.position.y = NECK - 0.15 + 0.7
    this.flame.add(this.light, this.rim)
    this.light.position.y = BASKET_TOP + 1.4
    this.group.add(this.flame)

    this.flame.visible = false
  }

  /**
   * @param burner 0..1 throttle
   * @param time seconds, drives the flicker
   * @param vent 0..1 top-vent puff
   * @param dt frame seconds
   * @param speed forward metres/second, so smoke is left behind
   */
  update(burner: number, time: number, vent: number, dt = 0, speed = 0): void {
    const throttle = Math.min(1, Math.max(0, burner))
    this.flame.visible = throttle > 0.02

    // Two base-anchored teardrop shells share one throttle stretch; two
    // incommensurate sines per shell keep the flutter from repeating. Venting
    // adds a small buffet to the plume without changing its lit height.
    const heightScale = 0.45 + 1.15 * throttle
    const buffet = 1 + Math.min(1, Math.max(0, vent)) * 0.7
    for (const layer of this.flameLayers) {
      const wobble = Math.sin(time * 37 + layer.phase)
      const flutter = Math.sin(time * 61.7 + layer.phase * 1.7)
      const flicker = 1 + wobble * 0.08 + flutter * 0.05
      const width = 1 + wobble * 0.05 + flutter * 0.03
      layer.mesh.scale.set(width, heightScale * flicker, width)
      layer.mesh.position.x = Math.sin(time * 23 + layer.phase) * 0.07 * throttle * buffet
      layer.mesh.position.z = Math.cos(time * 29 + layer.phase) * 0.07 * throttle * buffet
    }

    const flicker = 0.85 + Math.sin(time * 37) * 0.08 + Math.sin(time * 61.7) * 0.05
    this.light.intensity = throttle * 140 * flicker
    this.light.distance = 70

    ;(this.rim.material as MeshBasicMaterial).opacity = 0.12 + 0.4 * throttle
    this.envelopeMaterial.emissiveIntensity = 0.55 + throttle * 0.9

    this.stepSmoke(dt, speed, time)
  }

  /**
   * Diegetic damage state: a torn envelope streams smoke and wears a scorched
   * tint; ice builds a pale shell over the upper envelope.
   */
  setCondition(damaged: boolean, ice: number): void {
    if (damaged !== this.smoked) {
      this.smoked = damaged
      this.envelopeMaterial.color.copy(this.baseColor)
      if (damaged) this.envelopeMaterial.color.lerp(new Color('#5d3227'), 0.55)
    }
    this.iceShell.visible = ice > 0.02
    ;(this.iceShell.material as MeshStandardMaterial).opacity = Math.min(0.85, ice)
    this.iceShell.scale.setScalar(1.012)
  }

  private stepSmoke(dt: number, speed: number, time: number): void {
    const positions = this.smokePositions
    const alphas = this.smokeAlphas
    let alive = false
    for (let index = 0; index < SMOKE_COUNT; index += 1) {
      if (this.smokeLife[index] <= 0) continue
      alive = true
      this.smokeLife[index] -= dt
      const fade = Math.min(1, this.smokeLife[index] / 1.9)
      alphas[index] = fade
      const z = positions[index * 3 + 2] + (speed * 0.9 + 3) * dt
      positions[index * 3] += Math.sin(time * 3 + index) * 0.35 * dt
      positions[index * 3 + 1] += this.smokeRise[index] * dt
      positions[index * 3 + 2] = z
      this.smokeSizes[index] += dt * 2.6
      if (this.smokeLife[index] <= 0) {
        alphas[index] = 0
        positions[index * 3 + 1] = -9000
      }
    }

    if (this.smoked && dt > 0) {
      this.smokeSpawn += dt * 16
      while (this.smokeSpawn >= 1) {
        this.smokeSpawn -= 1
        const index = this.smokeLife.findIndex(life => life <= 0)
        if (index < 0) break
        positions[index * 3] = (Math.random() * 2 - 1) * 1.1
        positions[index * 3 + 1] = NECK + Math.random() * 1.4
        positions[index * 3 + 2] = 0
        this.smokeLife[index] = 1.4 + Math.random() * 1.1
        this.smokeRise[index] = 1.6 + Math.random() * 1.6
        this.smokeSizes[index] = 2.4 + Math.random() * 2
        alphas[index] = 0.9
        alive = true
      }
    }

    if (alive) {
      ;(this.smokeGeometry.getAttribute('position') as BufferAttribute).needsUpdate = true
      ;(this.smokeGeometry.getAttribute('aAlpha') as BufferAttribute).needsUpdate = true
      ;(this.smokeGeometry.getAttribute('aSize') as BufferAttribute).needsUpdate = true
    }
  }

  /** Banking sway while turning; also used for storm turbulence. */
  setBank(roll: number, pitch: number): void {
    this.group.rotation.z = roll
    this.group.rotation.x = pitch
  }

  dispose(): void {
    this.group.traverse(object => {
      if (object instanceof Mesh) {
        object.geometry.dispose()
        const material = object.material
        if (Array.isArray(material)) {
          material.forEach(entry => entry.dispose())
        } else {
          material.dispose()
        }
      }
    })
  }
}
