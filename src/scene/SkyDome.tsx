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
