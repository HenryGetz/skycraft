import { useMemo } from 'react'
import {
  BackSide,
  Color,
  ShaderMaterial,
  Vector3
} from 'three'

export const SUN_DIRECTION = new Vector3(-0.48, -0.44, 0.76).normalize()
export const SKY_HORIZON = new Color('#cfe0ef')

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float total = 0.0; float amp = 0.55;
  for (int i = 0; i < 4; i++) { total += noise(p) * amp; p *= 2.07; amp *= 0.5; }
  return total;
}

void main() {
  vec3 dir = normalize(vDir);
  float up = max(dir.z, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.62));
  float below = smoothstep(0.0, -0.08, dir.z);
  col = mix(col, uHorizon * 0.78, below);
  float cosSun = max(dot(dir, uSun), 0.0);
  col += uSunColor * pow(cosSun, 3.0) * 0.18;
  col += uSunColor * pow(cosSun, 90.0) * 0.45;
  col += uSunColor * pow(cosSun, 2600.0) * 7.0;
  float veil = smoothstep(0.55, 0.95, fbm(dir.xy * 3.4 + dir.z * 1.7));
  col = mix(col, vec3(0.96, 0.97, 1.0), veil * 0.16 * smoothstep(0.05, 0.4, up));
  gl_FragColor = vec4(col, 1.0);
}
`

export function SkyDome() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uSun: { value: SUN_DIRECTION },
          uZenith: { value: new Color('#1f5fae') },
          uHorizon: { value: SKY_HORIZON },
          uSunColor: { value: new Color(1.0, 0.86, 0.62) }
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false
      }),
    []
  )

  return (
    <mesh renderOrder={-1} material={material} frustumCulled={false}>
      <sphereGeometry args={[18000, 48, 32]} />
    </mesh>
  )
}
