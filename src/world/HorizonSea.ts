import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Camera
} from 'three'

import { CURVATURE, CURVATURE_FLAT, SEA_LEVEL } from './TerrainField'

/**
 * Far water: the ocean beyond the detailed water plane, out to twenty
 * kilometres.
 *
 * The detailed plane carries the shoreline tint and foam but is only 8 km
 * across; this one is a coarse grid on the same curvature so the two surfaces
 * meet exactly at the seam. It owns no textures and no noise: the deep colour
 * plus the terrain fog is all a piece of sea this far away can resolve.
 */

const SPAN = 40000
const SEGMENTS = 16
const STEP = SPAN / SEGMENTS

const VERTEX = /* glsl */ `
uniform vec2 uCenter;
uniform vec2 uFocus;
uniform float uCurvature;
uniform float uFlatRange;
uniform float uSeaLevel;

varying vec3 vWorld;

void main() {
  vec2 world = uCenter + position.xz;
  vec2 away = world - uFocus;
  float past = max(0.0, length(away) - uFlatRange);
  vWorld = vec3(world.x, uSeaLevel - uCurvature * past * past, world.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uDeep;
uniform vec3 uFogColor;
uniform float uFogDensity;

varying vec3 vWorld;

void main() {
  float distance = length(vWorld - cameraPosition);
  float fog = 1.0 - exp(-pow(distance * uFogDensity, 2.0));
  // Beyond the detailed 7 km sea this plate is pure horizon: force it to the
  // exact fog colour the sky's horizon band uses, or it reads as a dark shelf
  // sitting under the haze.
  fog = max(fog, smoothstep(6200.0, 8200.0, distance));
  vec3 color = mix(uDeep, uFogColor, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export class HorizonSea {
  readonly mesh: Mesh

  private readonly material: ShaderMaterial

  constructor() {
    const geometry = new PlaneGeometry(SPAN, SPAN, SEGMENTS, SEGMENTS)
    geometry.rotateX(-Math.PI / 2)

    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uCenter: { value: new Vector2() },
        uFocus: { value: new Vector3() },
        uCurvature: { value: CURVATURE },
        uFlatRange: { value: CURVATURE_FLAT },
        uSeaLevel: { value: SEA_LEVEL },
        uDeep: { value: new Color('#0b4b73') },
        uFogColor: { value: new Color('#cbd8e4') },
        uFogDensity: { value: 0.00022 }
      }
    })

    this.mesh = new Mesh(geometry, this.material)
    this.mesh.name = 'horizon-sea'
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    // Sits just under the detailed water so the foam pass always wins the
    // shared pixels.
    this.mesh.position.y = -1.5
    this.mesh.updateMatrix()
  }

  update(camera: Camera): void {
    const uniforms = this.material.uniforms
    const focus = uniforms.uFocus.value as Vector3
    focus.set(camera.position.x, 0, camera.position.z)
    // Snapping the centre to the grid step keeps the vertices fixed in world
    // space, so the far grid never shimmers against the near one.
    ;(uniforms.uCenter.value as Vector2).set(
      Math.round(camera.position.x / STEP) * STEP,
      Math.round(camera.position.z / STEP) * STEP
    )
  }

  setAtmosphere(fogColor: Color, fogDensity: number): void {
    const uniforms = this.material.uniforms
    ;(uniforms.uFogColor.value as Color).copy(fogColor)
    uniforms.uFogDensity.value = fogDensity
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
