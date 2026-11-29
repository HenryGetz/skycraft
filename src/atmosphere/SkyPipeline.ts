import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
  type Texture
} from 'three'

import type { WeatherParams } from '../types'

/**
 * The sky: one full-screen quad, one draw call.
 *
 * The gradient is analytic: three authored stops (horizon, mid, zenith), each
 * pair mixed in its own elevation band so warm and cool never meet, plus a
 * sun glow band. Backdrop clouds are two taps into the pre-baked cloud atlas,
 * projected on the deck altitude and scrolling with the wind. No FBM loop, no
 * raymarch, and nothing that can paint a hue outside the palette.
 */

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform mat4 uInvProjection;
uniform mat4 uCameraMatrix;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform sampler2D uClouds;
uniform float uTime;
uniform float uCover;
uniform float uDarkness;
uniform float uFlash;

varying vec2 vUv;

void main() {
  vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 view = uInvProjection * clip;
  view /= view.w;
  vec3 dir = normalize((uCameraMatrix * vec4(view.xyz, 0.0)).xyz);

  // Three authored stops. The horizon/mid pair resolves below 0.24 elevation
  // and the mid/zenith pair takes over above 0.16, so the warm horizon and the
  // blue zenith never meet directly and cannot blend through olive or mauve.
  float up = clamp(dir.y, 0.0, 1.0);
  vec3 color = mix(uHorizon, uMid, smoothstep(0.0, 0.24, up));
  color = mix(color, uZenith, smoothstep(0.16, 0.9, up));

  // Horizon haze: the band is the exact fog colour of the terrain, so distant
  // ridges dissolve into the sky instead of ending on a wall.
  float haze = 1.0 - smoothstep(-0.02, 0.12, dir.y);
  // Full weight at the horizon: the terrain's outer edge is fogged to this
  // exact colour, so at 0.9 the edge drew as a pale shelf against it.
  color = mix(color, uFogColor, haze);

  // Sun glow, strongest just above the horizon.
  float sunDot = max(dot(dir, uSunDir), 0.0);
  color += uSunColor * pow(sunDot, 8.0) * 0.24 * (1.0 - up * 0.5);
  color += uSunColor * pow(sunDot, 220.0) * 0.9;

  // Backdrop clouds on a deck a kilometre overhead: two taps, drifting with
  // the wind. Sampling by direction keeps the band flat to the horizon.
  // Continuous in elevation: a hard clamp here smears the deck into radial
  // columns right above the horizon.
  float t = 1100.0 / (max(dir.y, 0.0) + 0.06);
  vec2 deck = uCameraPos.xz + dir.xz * t;
  vec2 drift = vec2(uTime * 5.0, uTime * 2.0);
  vec3 broad = texture2D(uClouds, (deck + drift) * 0.00034).rgb;
  vec3 fine = texture2D(uClouds, (deck - drift * 0.55) * 0.00052 + vec2(0.37, 0.61)).rgb;
  float field = broad.r * 0.58 + fine.g * 0.42 + broad.b * 0.16;
  float cover = smoothstep(0.46 - uCover * 0.3, 0.7 - uCover * 0.22, field);
  // The deck's far uv lands on a mipped average, so without this the
  // horizon fills in as a solid white sheet instead of a row of clouds.
  // A 4-degree cut-off made the deck vanish along a visible line; fading out
  // over 20 degrees lets the cloud band dissolve into the horizon haze.
  cover *= smoothstep(0.0, 0.35, dir.y);
  cover *= 1.0 - uDarkness * 0.5;

  // Storm clouds go slate with the sky instead of staying sunlit white.
  vec3 litCloud = mix(vec3(1.0), uMid * 0.82, clamp(uDarkness * 1.1, 0.0, 0.94));
  vec3 cloud = mix(uFogColor, litCloud, smoothstep(0.06, 0.55, dir.y));
  cloud = mix(cloud * 0.7, cloud, smoothstep(0.15, 0.8, field));
  color = mix(color, cloud, cover * 0.9);

  color += uFlash * uSunColor * 0.35;
  color = clamp(color, vec3(0.0), vec3(4.0));
  if (!(color.r >= 0.0) || !(color.g >= 0.0) || !(color.b >= 0.0)) discard;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`

export class SkyPipeline {
  readonly mesh: Mesh

  private readonly material: ShaderMaterial
  private readonly sunDirection = new Vector3(-0.5, 0.79, 0.36).normalize()

  constructor(clouds: Texture) {
    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uInvProjection: { value: null },
        uCameraMatrix: { value: null },
        uCameraPos: { value: new Vector3() },
        uSunDir: { value: this.sunDirection },
        uZenith: { value: new Color('#1d4ed8') },
        uMid: { value: new Color('#60a5fa') },
        uHorizon: { value: new Color('#dbeafe') },
        uSunColor: { value: new Color('#fff1dd') },
        uFogColor: { value: new Color('#cbd8e4') },
        uClouds: { value: clouds },
        uTime: { value: 0 },
        uCover: { value: 0.42 },
        uDarkness: { value: 0 },
        uFlash: { value: 0 }
      },
      depthTest: false,
      depthWrite: false
    })

    this.mesh = new Mesh(new PlaneGeometry(2, 2), this.material)
    this.mesh.name = 'sky'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -100
    this.mesh.matrixAutoUpdate = false
  }

  update(camera: PerspectiveCamera, weather: WeatherParams, time: number, flash: number): void {
    const uniforms = this.material.uniforms
    uniforms.uInvProjection.value = camera.projectionMatrixInverse
    uniforms.uCameraMatrix.value = camera.matrixWorld
    ;(uniforms.uCameraPos.value as Vector3).copy(camera.position)
    uniforms.uTime.value = time
    uniforms.uFlash.value = Math.min(1, Math.max(0, flash))

    const zenith = uniforms.uZenith.value as Color
    zenith.setHex(weather.zenithColor)
    const mid = uniforms.uMid.value as Color
    mid.setHex(weather.midColor)
    const horizon = uniforms.uHorizon.value as Color
    horizon.setHex(weather.horizonColor)
    ;(uniforms.uFogColor.value as Color).setHex(weather.fogColor)

    const darkness = Math.min(1, Math.max(0, weather.skyDarkness))
    uniforms.uCover.value = Math.min(1, 0.34 + darkness * 0.34 + weather.rain * 0.2 + weather.snow * 0.16)
    uniforms.uDarkness.value = Math.min(0.92, darkness * 0.8 + weather.rain * 0.2)
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
