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
  vec2 world = uCenter + local;

  float height = terrainHeight(world);
  float step = ${(TILE_STEP * 0.5).toFixed(2)};
  float hx = terrainHeight(world + vec2(step, 0.0));
  float hz = terrainHeight(world + vec2(0.0, step));
  vec3 normal = normalize(vec3(height - hx, step, height - hz));

  vec2 away = world - uFocus;
  float curvedY = height - uCurvature * dot(away, away);

  vWorld = vec3(world.x, curvedY, world.y);
  vNormalW = normal;
  // Height and slope travel to the fragment stage; the palette bands are mixed
  // per pixel so a 24 m vertex step never smears a snow line down a cliff.
  vAbove = height - uSeaLevel;

  vec3 transformed = vec3(local.x, curvedY, local.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(transformed, 1.0);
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
  // poured plastic, and breaks the banding of the height-based palette.
  vec2 grainUv = vWorld.xz * 0.0011;
  vec2 grainSample = texture2D(uDetail, grainUv).rg;
  float grain = mix(0.84, 1.16, grainSample.r * 0.65 + grainSample.g * 0.35);

  float above = vAbove;
  // Bands track the real height distribution (median land ~90 m), so most of
  // the ground reads as turf and only shorelines and summits change colour.
  vec3 albedo = mix(sand, grass, smoothstep(1.2, 9.0, above));
  albedo = mix(albedo, forest, smoothstep(28.0, 120.0, above));
  // Height takes the colour off the forest before the slope term does: these
  // ranges are wide, smooth domes where the normal never gets steep enough to
  // read as stone on its own.
  albedo = mix(albedo, rock, smoothstep(180.0, 380.0, above));
  albedo = mix(albedo, rock, smoothstep(0.58, 0.38, normal.y));
  albedo = mix(albedo, rockHi, smoothstep(520.0, 760.0, above));
  float snowy = smoothstep(uSnowLine, uSnowLine + 55.0, above) * smoothstep(0.35, 0.62, normal.y);
  albedo = mix(albedo, snow, snowy);
  // Beach line: sand wins right at the water, then hands over to the turf.
  // Sand belongs to gentle shores only: on a cliff face the height varies
  // across one cell, and an ungated beach term paints a pale smear down it.
  float beach = (1.0 - smoothstep(0.4, 1.8, above)) * smoothstep(0.55, 0.85, normal.y);
  albedo = mix(albedo, sand, beach);
  albedo *= grain;

  // Lambert with the 1/pi normalisation baked in: albedo x (sky + sun) stays
  // inside 0..1.1 for the authored palettes, so ACES never clips to white.
  vec3 light = vec3(uAmbient * (0.55 + 0.45 * sky)) + uSunColor * uSunIntensity * diffuse * 0.318;
  vec3 color = albedo * light * 0.88;

  float distance = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-pow(distance * uFogDensity, 2.0));
  // Only the last 100 m of the grid dissolves: the curvature drop already puts
  // the far edge below the horizon, and a wider ramp turned the whole outer
  // third of the world into a white shelf.
  fog = max(fog, smoothstep(2500.0, 2600.0, distance));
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
    this.center.set(
      Math.round(focusX / TILE_STEP) * TILE_STEP,
      Math.round(focusZ / TILE_STEP) * TILE_STEP
    )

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
