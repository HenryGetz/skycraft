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

import { CURVATURE, SEA_LEVEL, TERRAIN_FIELD_GLSL, terrainHeight } from './TerrainField'

/**
 * One water plane for the whole world.
 *
 * Vertices ride the same curvature as the terrain, and each one probes the
 * shared height field once so the shader knows the water depth under it: that
 * depth drives the turquoise-to-deep-blue tint and the shoreline foam. Surface
 * detail is a single tap into the pre-baked ripple atlas, so there is no
 * per-pixel noise and no tiled grid: the atlas is sampled in world space with
 * mipmaps and anisotropy.
 */

const WATER_SPAN = 4160
const WATER_SEGMENTS = 64

const WATER_STEP = WATER_SPAN / WATER_SEGMENTS

const VERTEX = /* glsl */ `
${TERRAIN_FIELD_GLSL}

uniform vec2 uCenter;
uniform vec2 uFocus;
uniform float uCurvature;
uniform float uSeaLevel;

varying vec3 vWorld;
varying float vDepth;

void main() {
  vec2 local = position.xz;
  vec2 gridPos = uCenter + local;
  // Same split as the terrain: snapped sample, fractional model offset.
  vec3 wp = (modelMatrix * vec4(local.x, uSeaLevel, local.y, 1.0)).xyz;
  vec2 away = wp.xz - uFocus;
  wp.y -= uCurvature * dot(away, away);
  vDepth = max(0.0, uSeaLevel - terrainHeight(gridPos));
  vWorld = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D uRipple;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uAmbient;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;

varying vec3 vWorld;
varying float vDepth;

void main() {
  vec3 view = normalize(cameraPosition - vWorld);
  float distance = length(cameraPosition - vWorld);

  // Two taps, both mipped: ripple slope fades out with distance so the far
  // plane stays a clean colour instead of shimmering.
  float rippleFade = 1.0 - smoothstep(120.0, 1500.0, distance);
  vec2 uv = vWorld.xz * 0.014 + vec2(uTime * 0.004, uTime * 0.0025);
  vec3 ripple = texture2D(uRipple, uv).rgb * 0.65 + texture2D(uRipple, uv * 2.03 + 0.37).rgb * 0.35;
  vec2 slope = (ripple.rg - 0.5) * rippleFade;
  vec3 normal = normalize(vec3(slope.x * 1.4, 1.0, slope.y * 1.4));

  vec3 water = mix(uShallow, uDeep, smoothstep(2.0, 60.0, vDepth));
  float diffuse = max(dot(normal, uSunDir), 0.0) * 0.25 + 0.75;
  float specular = pow(max(dot(reflect(-uSunDir, normal), view), 0.0), 120.0) * uSunIntensity;
  float foam = smoothstep(2.6, 0.2, vDepth) * smoothstep(0.52, 0.82, ripple.b);
  vec3 color = water * (uAmbient * 0.75 + diffuse * 0.5) + uSunColor * specular * 0.9;
  color = mix(color, uFoam, foam * 0.6);

  float fog = 1.0 - exp(-pow(distance * uFogDensity, 2.0));
  color = mix(color, uFogColor, clamp(fog, 0.0, 0.97));

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export class WaterPlane {
  readonly mesh: Mesh

  private readonly material: ShaderMaterial
  private readonly center = new Vector2()
  private readonly focus = new Vector2()

  constructor(ripple: Texture) {
    const geometry = new PlaneGeometry(WATER_SPAN, WATER_SPAN, WATER_SEGMENTS, WATER_SEGMENTS)
    geometry.rotateX(-Math.PI / 2)

    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uCenter: { value: this.center },
        uFocus: { value: this.focus },
        uCurvature: { value: CURVATURE },
        uSeaLevel: { value: SEA_LEVEL },
        uRipple: { value: ripple },
        uShallow: { value: new Color('#268d90') },
        uDeep: { value: new Color('#0a4468') },
        uFoam: { value: new Color('#dff6f5') },
        uSunDir: { value: new Vector3(-0.5, 0.79, 0.36).normalize() },
        uSunColor: { value: new Color('#fff1dd') },
        uSunIntensity: { value: 1.1 },
        uAmbient: { value: 0.5 },
        uFogColor: { value: new Color('#cbd8e4') },
        uFogDensity: { value: 0.00022 },
        uTime: { value: 0 }
      }
    })

    this.mesh = new Mesh(geometry, this.material)
    this.mesh.name = 'water-plane'
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
  }

  update(camera: Camera, time: number): void {
    this.focus.set(camera.position.x, camera.position.z)
    const snapX = Math.round(camera.position.x / WATER_STEP) * WATER_STEP
    const snapZ = Math.round(camera.position.z / WATER_STEP) * WATER_STEP
    this.center.set(snapX, snapZ)
    this.mesh.position.set(camera.position.x - snapX, 0, camera.position.z - snapZ)
    this.mesh.updateMatrix()
    this.material.uniforms.uTime.value = time
  }

  /** Ground height used by the shader's depth probe; mirrors the terrain. */
  sampleGround(x: number, z: number): number {
    return terrainHeight(x, z)
  }

  setAtmosphere(sunDirection: Vector3, sunColor: Color, sunIntensity: number, ambient: number, fogColor: Color, fogDensity: number): void {
    const uniforms = this.material.uniforms
    uniforms.uSunDir.value = sunDirection
    ;(uniforms.uSunColor.value as Color).copy(sunColor)
    uniforms.uSunIntensity.value = sunIntensity
    uniforms.uAmbient.value = ambient
    ;(uniforms.uFogColor.value as Color).copy(fogColor)
    uniforms.uFogDensity.value = fogDensity
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
