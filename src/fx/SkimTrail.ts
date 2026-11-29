import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
  type Camera
} from 'three'

import type { SkimSurface } from '../gameplay/BalloonController'

/**
 * Surface-matched trail for terrain skimming: water spray, kicked-up snow or
 * dry dust, emitted in world space from under the basket so the particles stay
 * behind the balloon instead of travelling with it.
 */
const COUNT = 180

const VERTEX = /* glsl */ `
  attribute vec3 color;
  attribute float aAlpha;
  attribute float aSize;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * (28.0 / max(2.0, -mv.z)), 1.0, 12.0);
  }
`

const FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5 || vAlpha < 0.004) discard;
    gl_FragColor = vec4(vColor, smoothstep(0.5, 0.1, d) * vAlpha * 0.75);
  }
`

const SURFACE_COLORS: Record<SkimSurface, [number, number, number]> = {
  water: [0.82, 0.92, 1],
  snow: [0.98, 0.99, 1],
  ground: [0.72, 0.62, 0.46]
}

export class SkimTrail {
  readonly points: Points
  private readonly geometry = new BufferGeometry()
  private readonly positions = new Float32Array(COUNT * 3)
  private readonly colors = new Float32Array(COUNT * 3)
  private readonly alphas = new Float32Array(COUNT)
  private readonly sizes = new Float32Array(COUNT)
  private readonly life = new Float32Array(COUNT)
  private readonly rise = new Float32Array(COUNT)
  private readonly tint = new Color()
  private spawnAccumulator = 0
  private readonly colorAttribute: BufferAttribute
  private readonly alphaAttribute: BufferAttribute
  private readonly sizeAttribute: BufferAttribute
  private readonly positionAttribute: BufferAttribute

  constructor() {
    for (let index = 0; index < COUNT; index += 1) this.positions[index * 3 + 1] = -9000
    this.positionAttribute = new BufferAttribute(this.positions, 3)
    this.colorAttribute = new BufferAttribute(this.colors, 3)
    this.alphaAttribute = new BufferAttribute(this.alphas, 1)
    this.sizeAttribute = new BufferAttribute(this.sizes, 1)
    this.geometry.setAttribute('position', this.positionAttribute)
    this.geometry.setAttribute('color', this.colorAttribute)
    this.geometry.setAttribute('aAlpha', this.alphaAttribute)
    this.geometry.setAttribute('aSize', this.sizeAttribute)

    this.points = new Points(
      this.geometry,
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false
      })
    )
    this.points.frustumCulled = false
    this.points.renderOrder = 2
  }

  /**
   * @param skim  0..1 engagement, gates emission rate
   * @param speed forward speed, pushes the trail backwards
   */
  update(
    dt: number,
    camera: Camera,
    skim: number,
    surface: SkimSurface,
    x: number,
    groundY: number,
    z: number,
    speed: number
  ): void {
    void camera
    const active = skim > 0.12
    for (let index = 0; index < COUNT; index += 1) {
      if (this.life[index] <= 0) continue
      this.life[index] -= dt
      if (this.life[index] <= 0) {
        this.alphas[index] = 0
        this.positions[index * 3 + 1] = -9000
        continue
      }
      this.alphas[index] = Math.min(1, this.life[index] / 0.9) * 0.9
      this.positions[index * 3 + 1] += this.rise[index] * dt
      this.positions[index * 3 + 2] += speed * 0.55 * dt
      this.positions[index * 3] += Math.sin(this.life[index] * 11 + index) * 0.6 * dt
    }

    if (active) {
      this.spawnAccumulator += dt * (26 + 34 * skim)
      const color = SURFACE_COLORS[surface]
      while (this.spawnAccumulator >= 1) {
        this.spawnAccumulator -= 1
        const index = this.life.findIndex(value => value <= 0)
        if (index < 0) break
        this.positions[index * 3] = x + (Math.random() * 2 - 1) * 2.4
        this.positions[index * 3 + 1] = groundY + 0.5 + Math.random() * 1.4
        this.positions[index * 3 + 2] = z - 3 - Math.random() * 3
        this.life[index] = 0.7 + Math.random() * 0.9
        this.rise[index] = surface === 'water' ? 4 + Math.random() * 5 : 1.6 + Math.random() * 2.6
        this.sizes[index] = surface === 'water' ? 2.6 + Math.random() * 2.4 : 3 + Math.random() * 3
        this.tint.setRGB(color[0], color[1], color[2])
        this.colors[index * 3] = this.tint.r
        this.colors[index * 3 + 1] = this.tint.g
        this.colors[index * 3 + 2] = this.tint.b
        this.alphas[index] = 0.9
      }
    }

    this.positionAttribute.needsUpdate = true
    this.colorAttribute.needsUpdate = true
    this.alphaAttribute.needsUpdate = true
    this.sizeAttribute.needsUpdate = true
  }

  dispose(): void {
    this.geometry.dispose()
    ;(this.points.material as ShaderMaterial).dispose()
  }
}
