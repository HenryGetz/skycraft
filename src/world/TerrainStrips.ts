import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  ShaderMaterial,
  Vector3,
  type Camera,
  type Texture
} from 'three'

import type { BiomeStage } from './TerrainField'
import { CURVATURE, CURVATURE_FLAT, snowLineOf, reliefAt, terrainHeight } from './TerrainField'

/**
 * Rigid conveyor of pre-baked terrain strips.
 *
 * The world used to be a camera-centred disc whose vertex shader evaluated the
 * height field every frame. Any dependence on the camera made the ridge lines
 * pitch and swell as they approached, and the disc's interpolated cells changed
 * world position every frame. This replaces it with eight ordinary meshes whose
 * vertex data is written once, at recycle time, and then never touched again:
 * a mountain is a triangle soup that only ever translates. Wave motion is
 * therefore impossible by construction, not by tuning.
 *
 * Layout: strips are world-fixed. Each covers `STRIP_WIDTH` across and
 * `STRIP_DEPTH` along -Z, anchored by `anchorZ` (the world Z of its near edge).
 * When a strip falls behind the camera it teleports exactly one strip depth
 * further ahead and is re-baked from the shared field, so the boundary vertices
 * of neighbours come from the same `terrainHeight` call and the seam is exact.
 */

const STRIP_COUNT = 8
const STRIP_WIDTH = 3200
const STRIP_DEPTH = 450
/** Quad counts. 110 x 18 = 3,960 triangles per strip, 31.7k for the ring. */
const COLUMNS = 110
const ROWS = 18
const VERTS_X = COLUMNS + 1
const VERTS_Z = ROWS + 1
const STEP_X = STRIP_WIDTH / COLUMNS
const STEP_Z = STRIP_DEPTH / ROWS
/** A strip is recycled once its near edge is this far behind the camera. */
const BEHIND_MARGIN = 60
/** The ring reaches this far ahead; the fragment fog is closed by then. */
const HORIZON_END = STRIP_COUNT * STRIP_DEPTH

const VERTEX = /* glsl */ `
uniform float uCurvature;
uniform float uSeaLevel;
uniform float uFlatRange;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vAbove;

void main() {
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;

  // Planetary curvature only beyond the flat range: under the balloon the
  // ground is a rigid plane, so an approaching hill cannot pitch upward like a
  // swell. Everything inside uFlatRange is the baked height, untouched.
  float away = length(wp.xz - cameraPosition.xz);
  float past = max(0.0, away - uFlatRange);
  wp.y -= uCurvature * past * past;

  vWorld = wp;
  // Strips are never rotated or scaled, so the baked normal is world-space.
  vNormalW = normal;
  vAbove = position.y - uSeaLevel;

  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uAmbient;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uSnowLine;
uniform float uHorizon;
uniform float uSeaLevel;

uniform vec3 uSandA;
uniform vec3 uSandB;
uniform vec3 uGrassA;
uniform vec3 uGrassB;
uniform vec3 uForestA;
uniform vec3 uForestB;
uniform vec3 uRockA;
uniform vec3 uRockB;
uniform vec3 uRockHiA;
uniform vec3 uRockHiB;
uniform vec3 uSnowA;
uniform vec3 uSnowB;
uniform float uPaletteMix;
uniform sampler2D uDetail;

varying float vAbove;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
  vec3 normal = normalize(vNormalW);
  float diffuse = max(dot(normal, uSunDir), 0.0);
  float sky = normal.y * 0.5 + 0.5;

  vec3 sand = mix(uSandA, uSandB, uPaletteMix);
  vec3 grass = mix(uGrassA, uGrassB, uPaletteMix);
  vec3 forest = mix(uForestA, uForestB, uPaletteMix);
  vec3 rock = mix(uRockA, uRockB, uPaletteMix);
  vec3 rockHi = mix(uRockHiA, uRockHiB, uPaletteMix);
  vec3 snow = mix(uSnowA, uSnowB, uPaletteMix);

  // One atlas tap: 2.2 km-scale grain that keeps the ranges from reading as
  // poured plastic; .b is a separate 400 m forest-patch mask.
  vec2 grainUv = vWorld.xz * 0.0011;
  vec3 grainSample = texture2D(uDetail, grainUv).rgb;
  float grain = mix(0.88, 1.12, grainSample.r * 0.65 + grainSample.g * 0.35);
  // .b is a forest mask: sampled at 0.4x the grain frequency so groves read as
  // 100-400 m woodland regions, and kept shallow. At full strength the small
  // end of this mask painted hard 20 m ink blots on the meadows.
  float groveSample = texture2D(uDetail, vWorld.xz * 0.00044).b;
  float grove = smoothstep(0.34, 0.86, groveSample);
  // Meadow breakup at 20-50 m: the scale the chase camera actually resolves.
  // Same atlas, two taps, low amplitude, so it mottles instead of tiling.
  float meadow = texture2D(uDetail, vWorld.xz * 0.02).g;
  float meadow2 = texture2D(uDetail, vWorld.xz * 0.055).r;
  grain *= 0.86 + meadow * 0.17 + meadow2 * 0.1;

  float above = vAbove;
  float crease = smoothstep(0.9, 0.42, normal.y);
  float depth = mix(0.86, 1.04, smoothstep(0.0, 220.0, above));

  vec3 albedo = mix(grass, mix(grass, forest, grove * 0.62), smoothstep(6.0, 90.0, above));
  // Wide, soft rock band. A narrow one turned every single-facet cliff into a
  // dark diagonal streak lying on the meadow.
  albedo = mix(albedo, rock, smoothstep(0.86, 0.34, normal.y));
  albedo = mix(albedo, rock, smoothstep(260.0, 430.0, above));
  albedo = mix(albedo, rockHi, smoothstep(560.0, 780.0, above));

  vec3 shadowSnow = mix(snow, vec3(0.34, 0.42, 0.56), 0.62);
  vec3 snowColor = mix(shadowSnow, snow, smoothstep(0.18, 0.55, diffuse));
  float snowy = smoothstep(uSnowLine, uSnowLine + 150.0, above) * smoothstep(0.26, 0.55, normal.y);
  snowy *= 0.72 + grainSample.r * 0.5;
  albedo = mix(albedo, snowColor, snowy);

  float beach = (1.0 - smoothstep(0.6, 3.5, above)) * smoothstep(0.80, 0.93, normal.y);
  albedo = mix(albedo, sand, beach);
  albedo *= grain * mix(1.0, 0.74, crease) * depth;

  vec3 skyLight = mix(vec3(0.52, 0.62, 0.80), uFogColor, sky) * mix(0.55, 1.0, sky);
  vec3 light = uAmbient * skyLight + uSunColor * uSunIntensity * diffuse * 0.42;
  vec3 color = albedo * light;

  float distance = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-pow(distance * uFogDensity, 2.0));
  // Close the ring into the haze well before the last strip ends: a visible
  // cut at the conveyor's edge would read as land spawning in.
  fog = max(fog, smoothstep(uHorizon * 0.5, uHorizon, distance));
  color = mix(color, uFogColor, clamp(fog, 0.0, 1.0));

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export interface TerrainAtmosphere {
  sunDirection: Vector3
  sunColor: Color
  sunIntensity: number
  ambient: number
  fogColor: Color
  fogDensity: number
}

interface Strip {
  mesh: Mesh
  geometry: BufferGeometry
  material: ShaderMaterial
  /** World Z of the strip's near (most negative) edge. */
  anchorZ: number
}

export class TerrainStrips {
  private readonly strips: Strip[] = []
  private readonly detail: Texture
  private readonly paletteColors: Record<string, Color>
  private readonly heightCache: Float32Array
  private readonly cacheStride = VERTS_X + 4

  private laidOut = false

  /** Highest bake time seen, ms; surfaced for the perf badge and QA. */
  lastBakeMs = 0
  maxBakeMs = 0
  bakeCount = 0

  constructor(detail: Texture) {
    this.detail = detail
    this.heightCache = new Float32Array(this.cacheStride * (VERTS_Z + 4))
    const paletteColor = (value: number): Color => new Color(value)
    this.paletteColors = {
      sandA: paletteColor(0xffffff),
      sandB: paletteColor(0xffffff),
      grassA: paletteColor(0xffffff),
      grassB: paletteColor(0xffffff),
      forestA: paletteColor(0xffffff),
      forestB: paletteColor(0xffffff),
      rockA: paletteColor(0xffffff),
      rockB: paletteColor(0xffffff),
      rockHiA: paletteColor(0xffffff),
      rockHiB: paletteColor(0xffffff),
      snowA: paletteColor(0xffffff),
      snowB: paletteColor(0xffffff)
    }

    for (let index = 0; index < STRIP_COUNT; index += 1) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(VERTS_X * VERTS_Z * 3), 3))
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array(VERTS_X * VERTS_Z * 3), 3))

      const indices = new Uint16Array(COLUMNS * ROWS * 6)
      let cursor = 0
      for (let j = 0; j < ROWS; j += 1) {
        for (let i = 0; i < COLUMNS; i += 1) {
          const a = j * VERTS_X + i
          const b = a + 1
          const c = a + VERTS_X
          const d = c + 1
          indices[cursor] = a
          indices[cursor + 1] = c
          indices[cursor + 2] = b
          indices[cursor + 3] = b
          indices[cursor + 4] = c
          indices[cursor + 5] = d
          cursor += 6
        }
      }
      geometry.setIndex(new BufferAttribute(indices, 1))

      // Local X and Z never change: only heights are re-baked.
      const position = geometry.getAttribute('position') as BufferAttribute
      const array = position.array as Float32Array
      for (let j = 0; j < VERTS_Z; j += 1) {
        for (let i = 0; i < VERTS_X; i += 1) {
          const offset = (j * VERTS_X + i) * 3
          array[offset] = (i - COLUMNS / 2) * STEP_X
          array[offset + 2] = j * STEP_Z
        }
      }

      const material = new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uCurvature: { value: CURVATURE },
          uFlatRange: { value: CURVATURE_FLAT },
          uSeaLevel: { value: 0 },
          uSnowLine: { value: 420 },
          uHorizon: { value: HORIZON_END },
          uSunDir: { value: new Vector3(-0.5, 0.79, 0.36).normalize() },
          uSunColor: { value: new Color('#fff1dd') },
          uSunIntensity: { value: 1.1 },
          uAmbient: { value: 0.5 },
          uFogColor: { value: new Color('#cbd8e4') },
          uFogDensity: { value: 0.00022 },
          uPaletteMix: { value: 0 },
          uDetail: { value: this.detail },
          ...Object.fromEntries(
            Object.entries(this.paletteColors).map(([key, color]) => [
              `u${key[0].toUpperCase()}${key.slice(1)}`,
              { value: color }
            ])
          )
        }
      })

      const mesh = new Mesh(geometry, material)
      mesh.name = `terrain-strip-${index}`
      mesh.matrixAutoUpdate = true
      this.strips.push({ mesh, geometry, material, anchorZ: 0 })
    }
  }

  /** The meshes, so the caller can add one group or each strip. */
  get meshes(): readonly Mesh[] {
    return this.strips.map(strip => strip.mesh)
  }

  /**
   * Fills the ring ahead of the camera the first time, then recycles strips as
   * they fall behind. No per-frame vertex work: a strip only ever moves.
   */
  update(camera: Camera, stage: BiomeStage, atmosphere: TerrainAtmosphere, seaLevel: number): void {
    const cameraZ = camera.position.z

    // First frame, or a restart that jumped the camera back behind the ring:
    // lay the conveyor out from scratch, from the horizon back to the balloon.
    if (!this.laidOut) {
      for (let index = 0; index < STRIP_COUNT; index += 1) {
        const strip = this.strips[index]
        strip.anchorZ = cameraZ - (STRIP_COUNT - index) * STRIP_DEPTH
        this.bake(strip)
      }
      this.laidOut = true
    }

    // Recycle anything that has slipped behind the chase camera.
    let guard = 0
    let recycled = false
    for (;;) {
      let worst: Strip | null = null
      let worstZ = 0
      let frontZ = Infinity
      for (const strip of this.strips) {
        frontZ = Math.min(frontZ, strip.anchorZ)
        if (strip.anchorZ > cameraZ + BEHIND_MARGIN && strip.anchorZ > worstZ) {
          worst = strip
          worstZ = strip.anchorZ
        }
      }
      if (worst === null || guard > STRIP_COUNT * 4) break
      worst.anchorZ = frontZ - STRIP_DEPTH
      worst.mesh.position.z = worst.anchorZ
      this.bake(worst)
      recycled = true
      guard += 1
    }
    if (recycled) this.strips.forEach(strip => { strip.mesh.position.z = strip.anchorZ })

    this.updateMaterial(stage, atmosphere, seaLevel)
  }

  /** Ground height, metres: the shared field, no curvature (gameplay space). */
  sampleHeight(x: number, z: number): number {
    return terrainHeight(x, z)
  }

  reliefAt(worldZ: number): number {
    return reliefAt(worldZ)
  }

  private bake(strip: Strip): void {
    const start = performance.now()
    const position = strip.geometry.getAttribute('position') as BufferAttribute
    const normal = strip.geometry.getAttribute('normal') as BufferAttribute
    const positions = position.array as Float32Array
    const normals = normal.array as Float32Array
    const heights = this.heightCache
    const stride = this.cacheStride
    const anchorZ = strip.anchorZ
    const originX = -(STRIP_WIDTH / 2)

    // One extra row and column on each side, so the finite-difference normal at
    // a strip edge reads the same field samples as its neighbour's: the seam is
    // invisible in height and in lighting.
    for (let j = -2; j <= ROWS + 2; j += 1) {
      const worldZ = anchorZ + j * STEP_Z
      for (let i = -2; i <= COLUMNS + 2; i += 1) {
        const worldX = originX + i * STEP_X
        heights[(j + 2) * stride + (i + 2)] = terrainHeight(worldX, worldZ)
      }
    }

    for (let j = 0; j < VERTS_Z; j += 1) {
      const rowBase = j * VERTS_X
      for (let i = 0; i < VERTS_X; i += 1) {
        const index = rowBase + i
        const offset = index * 3
        const cached = (j + 2) * stride + (i + 2)
        const height = heights[cached]
        positions[offset + 1] = height

        // Two-cell stencil: one 29 m facet is narrower than the 90 m micro
        // octave, so a single-cell difference flipped isolated facets away from
        // the sun and they read as dark bars lying on the meadow.
        const left = heights[cached - 2]
        const right = heights[cached + 2]
        const back = heights[cached - 2 * stride]
        const front = heights[cached + 2 * stride]
        const nx = (left - right) / (4 * STEP_X)
        const nz = (back - front) / (4 * STEP_Z)
        const length = Math.hypot(nx, 1, nz)
        normals[offset] = nx / length
        normals[offset + 1] = 1 / length
        normals[offset + 2] = nz / length
      }
    }

    position.needsUpdate = true
    normal.needsUpdate = true
    strip.mesh.position.z = anchorZ
    strip.mesh.updateMatrix()
    // Bounding sphere is never used (frustumCulled off), but three still wants
    // one valid value when the mesh first renders.
    if (strip.geometry.boundingSphere === null) {
      strip.geometry.computeBoundingSphere()
    }
    const elapsed = performance.now() - start
    this.lastBakeMs = elapsed
    if (elapsed > this.maxBakeMs) this.maxBakeMs = elapsed
    this.bakeCount += 1
  }

  private updateMaterial(stage: BiomeStage, atmosphere: TerrainAtmosphere, seaLevel: number): void {
    const snowA = snowLineOf(stage.a)
    const snowB = snowLineOf(stage.b)
    const snowLine = snowA + (snowB - snowA) * stage.t
    const palette = this.paletteColors
    setColor(palette.sandA, stage.a.palette.sand)
    setColor(palette.sandB, stage.b.palette.sand)
    setColor(palette.grassA, stage.a.palette.grass)
    setColor(palette.grassB, stage.b.palette.grass)
    setColor(palette.forestA, stage.a.palette.forest)
    setColor(palette.forestB, stage.b.palette.forest)
    setColor(palette.rockA, stage.a.palette.rock)
    setColor(palette.rockB, stage.b.palette.rock)
    setColor(palette.rockHiA, stage.a.palette.rockHi)
    setColor(palette.rockHiB, stage.b.palette.rockHi)
    setColor(palette.snowA, stage.a.palette.snow)
    setColor(palette.snowB, stage.b.palette.snow)

    for (const strip of this.strips) {
      const uniforms = strip.material.uniforms
      uniforms.uSunDir.value = atmosphere.sunDirection
      ;(uniforms.uSunColor.value as Color).copy(atmosphere.sunColor)
      uniforms.uSunIntensity.value = atmosphere.sunIntensity
      uniforms.uAmbient.value = atmosphere.ambient
      ;(uniforms.uFogColor.value as Color).copy(atmosphere.fogColor)
      uniforms.uFogDensity.value = atmosphere.fogDensity
      uniforms.uSeaLevel.value = seaLevel
      uniforms.uPaletteMix.value = stage.t
      uniforms.uSnowLine.value = snowLine
    }
  }

  dispose(): void {
    for (const strip of this.strips) {
      strip.geometry.dispose()
      strip.material.dispose()
    }
  }
}

function setColor(target: Color, rgb: readonly [number, number, number]): void {
  target.setRGB(rgb[0], rgb[1], rgb[2])
}
