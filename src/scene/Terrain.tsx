import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Color, ShaderMaterial } from 'three'

import { run } from '../state/runStore'

const VERTEX = /* glsl */ `
uniform float uDistance;
varying vec3 vWorld;
varying float vHeight;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float total = 0.0; float amp = 0.55;
  for (int i = 0; i < 5; i++) { total += noise(p) * amp; p *= 2.03; amp *= 0.52; }
  return total;
}

void main() {
  vec3 pos = position;
  vec2 p = pos.xy * 0.00045;
  p.y += uDistance * 0.00045;
  float ridge = fbm(p * 1.7);
  float detail = fbm(p * 5.3 + 11.0);
  float height = pow(ridge * 0.75 + detail * 0.25, 1.3) * 980.0;
  // Corridor-scale spurs: 220 m features the pilot can weave around.
  height += (fbm(p * 22.0 + 31.0) - 0.5) * 300.0;
  pos.z += height;
  vHeight = height;
  vWorld = pos;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uRock;
uniform vec3 uHaze;
varying vec3 vWorld;
varying float vHeight;

void main() {
  float h = clamp(vHeight / 1180.0, 0.0, 1.0);
  vec3 col = mix(uLow, uHigh, smoothstep(0.05, 0.7, h));
  col = mix(col, uRock, smoothstep(0.62, 0.95, h));
  float river = 1.0 - smoothstep(0.0, 0.045, abs(fract(vWorld.x * 0.00035 + 0.25) - 0.5));
  col = mix(col, vec3(0.24, 0.38, 0.46), river * 0.75);
  float dist = length(vec2(vWorld.x, vWorld.y - ${''}0.0));
  float fog = smoothstep(8000.0, 26000.0, dist);
  col = mix(col, uHaze, fog);
  gl_FragColor = vec4(col, 1.0);
}
`

export function Terrain() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uDistance: { value: 0 },
          uLow: { value: new Color('#3f5530') },
          uHigh: { value: new Color('#7d8a52') },
          uRock: { value: new Color('#8c8577') },
          uHaze: { value: new Color('#cfe0ef') }
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT
      }),
    []
  )

  const uniforms = useRef(material.uniforms)

  useFrame(() => {
    const uniform = uniforms.current.uDistance
    if (uniform != null) uniform.value = run.distance
  })

  return (
    <mesh
      position={[0, 6000, 0]}
      material={material}
      frustumCulled={false}
    >
      <planeGeometry args={[60000, 60000, 128, 128]} />
    </mesh>
  )
}
