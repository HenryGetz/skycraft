import { useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { ShaderMaterial, Vector3, type PerspectiveCamera } from 'three'

import { run } from '../state/runStore'

/**
 * Local volumetric cumulus deck.
 *
 * The cloud model (weather map × height profile × shape erosion, Beer-Lambert
 * extinction with a two-tap sun march) follows three-geospatial's cloud shader,
 * but it is evaluated in scene metres instead of planet-scale atmosphere
 * coordinates, so individual cumulus read whole at a few hundred metres.
 */

const CLOUD_BASE = 1180
const CLOUD_THICKNESS = 1150
const SUN = new Vector3(-0.5, -0.36, 0.79).normalize()

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.999, 1.0);
}
`

const FRAGMENT = /* glsl */ `
precision highp float;

uniform mat4 uInvProjection;
uniform mat4 uCameraMatrix;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform float uScroll;
uniform float uBase;
uniform float uThickness;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uCloudLit;
uniform vec3 uCloudShadow;

varying vec2 vUv;

float hash13(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash13(i + vec3(0, 0, 0)), hash13(i + vec3(1, 0, 0)), f.x),
      mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x),
      f.y
    ),
    mix(
      mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
      mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x),
      f.y
    ),
    f.z
  );
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    sum += noise3(p) * amp;
    p *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

float density(vec3 p) {
  float h = (p.z - uBase) / uThickness;
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = vec3(p.x, p.y + uScroll, p.z);
  float weather = fbm3(q * vec3(0.0029, 0.0029, 0.0052) + vec3(3.1, 7.7, 1.3));
  float shape = fbm3(q * 0.011 + vec3(19.0, 4.0, 11.0));
  float coverage = smoothstep(0.515, 0.575, weather * 0.86 + shape * 0.26);
  float profile = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.52, 0.98, h));
  return coverage * profile;
}

vec3 skyColor(vec3 dir) {
  float up = max(dir.z, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.55));
  col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.08, dir.z));
  float sun = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * pow(sun, 6.0) * 0.12;
  col += uSunColor * pow(sun, 420.0) * 2.4;
  return col;
}

void main() {
  vec4 clip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 view = uInvProjection * clip;
  view /= view.w;
  vec3 dir = normalize((uCameraMatrix * vec4(view.xyz, 0.0)).xyz);

  vec3 background = skyColor(dir);

  float t0 = 0.0;
  float t1 = 0.0;
  if (abs(dir.z) < 1e-4) {
    if (uCameraPos.z < uBase || uCameraPos.z > uBase + uThickness) {
      gl_FragColor = vec4(background, 1.0);
      return;
    }
    t0 = 0.0;
    t1 = 6000.0;
  } else {
    float ta = (uBase - uCameraPos.z) / dir.z;
    float tb = (uBase + uThickness - uCameraPos.z) / dir.z;
    t0 = min(ta, tb);
    t1 = max(ta, tb);
  }
  t0 = max(t0, 0.0);
  t1 = min(t1, 2400.0);

  if (t1 <= t0) {
    gl_FragColor = vec4(background, 1.0);
    return;
  }

  float dt = (t1 - t0) / 48.0;
  float transmittance = 1.0;
  vec3 accum = vec3(0.0);
  float jitter = 0.5;

  for (int i = 0; i < 48; i++) {
    float t = t0 + dt * (float(i) + jitter);
    vec3 p = uCameraPos + dir * t;
    float d = density(p);
    if (d > 0.003) {
      float ao = 0.0;
      ao += density(p + uSunDir * 34.0);
      ao += density(p + uSunDir * 96.0) * 1.4;
      float sunT = exp(-ao * 1.15);
      float powder = 1.0 - exp(-d * 5.0);
      float phase = 0.6 + 0.4 * pow(max(dot(dir, uSunDir), 0.0), 4.0);
      vec3 lit = mix(uCloudShadow, uCloudLit, sunT);
      vec3 sampleColor = lit * phase * mix(0.72, 1.0, powder);
      float alpha = 1.0 - exp(-d * dt * 0.02);
      accum += sampleColor * alpha * transmittance;
      transmittance *= 1.0 - alpha;
      if (transmittance < 0.02) break;
    }
  }

  vec3 color = background * transmittance + accum;
  gl_FragColor = vec4(color, 1.0);
}
`

export function CloudsSky() {
  const camera = useThree(state => state.camera) as PerspectiveCamera
  const uniforms = useRef({
    uInvProjection: { value: camera.projectionMatrixInverse },
    uCameraMatrix: { value: camera.matrixWorld },
    uCameraPos: { value: new Vector3() },
    uSunDir: { value: SUN },
    uScroll: { value: 0 },
    uBase: { value: CLOUD_BASE },
    uThickness: { value: CLOUD_THICKNESS },
    uZenith: { value: new Vector3(0.18, 0.43, 0.74) },
    uHorizon: { value: new Vector3(0.83, 0.89, 0.95) },
    uSunColor: { value: new Vector3(1.0, 0.93, 0.8) },
    uCloudLit: { value: new Vector3(1.02, 1.0, 0.97) },
    uCloudShadow: { value: new Vector3(0.6, 0.69, 0.81) }
  })

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: uniforms.current,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        depthTest: false,
        depthWrite: false,
        transparent: false
      }),
    []
  )

  useFrame(() => {
    const u = uniforms.current
    u.uInvProjection.value = camera.projectionMatrixInverse
    u.uCameraMatrix.value = camera.matrixWorld
    u.uCameraPos.value.copy(camera.position)
    u.uScroll.value = run.distance
  })

  return (
    <mesh renderOrder={-1} frustumCulled={false} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  )
}
