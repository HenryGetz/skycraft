import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Camera,
  type Texture
} from 'three'

import type { BiomeStage } from './TerrainField'
import {
  CURVATURE,
  TILE_SEGMENTS,
  TILE_SIZE,
  TERRAIN_FIELD_GLSL,
  TILE_STEP,
  reliefAt,
  snowLineOf,
  terrainHeight
} from './TerrainField'

/**
 * The entire world in one draw call.
 *
 * A single 3.2 km grid follows the balloon, snapped to its own vertex spacing
 * so the surface never swims. Height, normal, biome colour and planetary
 * curvature are all evaluated in the vertex shader from `TERRAIN_FIELD_GLSL`;
 * the fragment stage is one interpolated colour, one diffuse term and an
 * exponential horizon fog. No texture taps, no noise, no marching.
 */

const VERTEX = /* glsl */ `
${TERRAIN_FIELD_GLSL}

uniform vec2 uCenter;
uniform vec2 uFocus;
uniform float uCurvature;
uniform float uSeaLevel;

uniform vec3 uSunDir;

varying vec3 vWorld;
varying vec3 vNormalW;
varying float vAbove;

void main() {
  vec2 local = position.xz;
  vec2 gridPos = uCenter + local;

  float height = terrainHeight(gridPos);
  float step = ${(TILE_STEP * 0.5).toFixed(2)};
  float hx = terrainHeight(gridPos + vec2(step, 0.0));
  float hz = terrainHeight(gridPos + vec2(0.0, step));
  vec3 normal = normalize(vec3(height - hx, step, height - hz));

  // Fractional scroll lives in the model matrix (mesh.position), the sample
  // coordinate stays on the snapped grid. That split is what makes the world
  // move every frame instead of jumping one 26 m cell at a time, while the
  // height field is still only ever evaluated on exact grid multiples.
  vec3 localPos = vec3(local.x, height, local.y);
  vec3 wp = (modelMatrix * vec4(localPos, 1.0)).xyz;
  vec2 away = wp.xz - uFocus;
  wp.y -= uCurvature * dot(away, away);

  vWorld = wp;
  vNormalW = normal;
  vAbove = height - uSeaLevel;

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
  // poured plastic; .b is a separate 400 m forest-patch mask, so low ground
  // is dark where trees would stand instead of one uniform turf green.
  vec2 grainUv = vWorld.xz * 0.0011;
  vec3 grainSample = texture2D(uDetail, grainUv).rgb;
  float grain = mix(0.88, 1.12, grainSample.r * 0.65 + grainSample.g * 0.35);
  float grove = smoothstep(0.42, 0.72, grainSample.b);

  float above = vAbove;
  // Creases: steep ground and valley floors darken before any colour choice,
  // which is what makes ridges read as rock instead of painted cardboard.
  float crease = smoothstep(0.94, 0.55, normal.y);
  float depth = mix(0.86, 1.04, smoothstep(0.0, 220.0, above));

  // Grass lowlands; heather at mid height; stone on anything steep; high rock.
  vec3 albedo = mix(grass, mix(grass, forest, grove * 0.8), smoothstep(6.0, 90.0, above));
  albedo = mix(albedo, rock, smoothstep(0.72, 0.45, normal.y));
  albedo = mix(albedo, rock, smoothstep(260.0, 430.0, above));
  albedo = mix(albedo, rockHi, smoothstep(560.0, 780.0, above));

  // Snow: on the sky-facing ground only, and its shadow flanks go blue-grey
  // rather than white. Sunlight never reaches those flanks, so a white albedo
  // there was what made every summit look pasted on.
  vec3 shadowSnow = mix(snow, vec3(0.34, 0.42, 0.56), 0.62);
  vec3 snowColor = mix(shadowSnow, snow, smoothstep(0.18, 0.55, diffuse));
  float snowy = smoothstep(uSnowLine, uSnowLine + 48.0, above) * smoothstep(0.30, 0.58, normal.y);
  albedo = mix(albedo, snowColor, snowy);

  // Sand is a shoreline sliver, not a band: only near-flat ground below ~4 m.
  float beach = (1.0 - smoothstep(0.6, 3.5, above)) * smoothstep(0.80, 0.93, normal.y);
  albedo = mix(albedo, sand, beach);
  albedo *= grain * mix(1.0, 0.74, crease) * depth;

  // Lambert with the 1/pi normalisation baked in. Sunlight is warm and
  // directional, shadows take their tint from the sky and the fog, and the
  // rock palette is dark enough that a strong sun reads as light, not paint.
  vec3 skyLight = mix(vec3(0.52, 0.62, 0.80), uFogColor, sky) * mix(0.55, 1.0, sky);
  vec3 light = uAmbient * skyLight + uSunColor * uSunIntensity * diffuse * 0.42;
  vec3 color = albedo * light;

  float distance = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-pow(distance * uFogDensity, 2.0));
  // Only the last 100 m of the grid dissolves: the curvature drop already puts
  // the far edge below the horizon, and a wider ramp turned the whole outer
  // third of the world into a white shelf.
  fog = max(fog, smoothstep(2000.0, 2320.0, distance));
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

export class TerrainMesh {
  readonly mesh: Mesh

  private readonly material: ShaderMaterial
  private readonly center = new Vector2()
  private readonly focus = new Vector2()
  private readonly paletteColors: Record<string, Color>

  constructor(detail: Texture) {
    const geometry = new PlaneGeometry(TILE_SIZE, TILE_SIZE, TILE_SEGMENTS, TILE_SEGMENTS)
    geometry.rotateX(-Math.PI / 2)

    const paletteColor = (hex: number): Color => new Color(hex)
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

    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uCenter: { value: this.center },
        uFocus: { value: this.focus },
        uCurvature: { value: CURVATURE },
        uSeaLevel: { value: 0 },
        uSnowLine: { value: 420 },
        uSunDir: { value: new Vector3(-0.5, 0.79, 0.36).normalize() },
        uSunColor: { value: new Color('#fff1dd') },
        uSunIntensity: { value: 1.1 },
        uAmbient: { value: 0.5 },
        uFogColor: { value: new Color('#cbd8e4') },
        uFogDensity: { value: 0.00022 },
        uPaletteMix: { value: 0 },
        uDetail: { value: detail },
        ...Object.fromEntries(
          Object.entries(this.paletteColors).map(([key, color]) => [
            `u${key[0].toUpperCase()}${key.slice(1)}`,
            { value: color }
          ])
        )
      }
    })

    this.mesh = new Mesh(geometry, this.material)
    this.mesh.name = 'terrain-field'
    // The grid always covers the visible world; culling it is never right.
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
  }

  /** Ground height, metres: the shared field, no curvature (gameplay space). */
  sampleHeight(x: number, z: number): number {
    return terrainHeight(x, z)
  }

  /**
   * Snaps the grid to the camera and uploads the biome pair and lighting.
   * Called once per frame; all the heavy work is in the vertex shader.
   */
  update(
    camera: Camera,
    stage: BiomeStage,
    atmosphere: TerrainAtmosphere,
    seaLevel: number
  ): void {
    const focusX = camera.position.x
    const focusZ = camera.position.z
    this.focus.set(focusX, focusZ)
    const snapX = Math.round(focusX / TILE_STEP) * TILE_STEP
    const snapZ = Math.round(focusZ / TILE_STEP) * TILE_STEP
    this.center.set(snapX, snapZ)
    // Snap the sampling grid, carry the remainder in the model matrix. The
    // pair sums to the camera position every frame, so the surface slides
    // continuously and the sampled field never switches cells mid-frame.
    this.mesh.position.set(focusX - snapX, 0, focusZ - snapZ)
    this.mesh.updateMatrix()

    const uniforms = this.material.uniforms
    uniforms.uSunDir.value = atmosphere.sunDirection
    ;(uniforms.uSunColor.value as Color).copy(atmosphere.sunColor)
    uniforms.uSunIntensity.value = atmosphere.sunIntensity
    uniforms.uAmbient.value = atmosphere.ambient
    ;(uniforms.uFogColor.value as Color).copy(atmosphere.fogColor)
    uniforms.uFogDensity.value = atmosphere.fogDensity
    uniforms.uSeaLevel.value = seaLevel
    uniforms.uPaletteMix.value = stage.t

    const snowA = snowLineOf(stage.a)
    const snowB = snowLineOf(stage.b)
    uniforms.uSnowLine.value = snowA + (snowB - snowA) * stage.t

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
  }

  /** Relief multiplier at a world Z, for the nature placement rules. */
  reliefAt(worldZ: number): number {
    return reliefAt(worldZ)
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}

function setColor(target: Color, rgb: readonly [number, number, number]): void {
  target.setRGB(rgb[0], rgb[1], rgb[2])
}
