// Rain drop billboard: animated on the GPU, wrapped around the camera.
uniform float uTime;
uniform float uIntensity;
uniform vec3 uWind;
uniform float uGravity;
uniform float uSpawnHeight;
uniform float uSpawnRadius;
uniform float uDropLength;
uniform float uOpacity;
uniform vec3 uCamera;
uniform vec3 uRight;
uniform vec3 uUp;

attribute vec2 aRandom; // seed, phase
attribute vec2 aCorner; // x: -1/1, y: 0 top / 1 bottom

varying float vAlpha;
varying vec2 vUv;

float hash(float n) { return fract(sin(n) * 43758.5453); }

void main() {
  float seed = aRandom.x;
  float phase = aRandom.y;

  float fallSpeed = uGravity * (0.8 + seed * 0.45);
  float t = uTime + phase * 13.0;

  vec3 base = position;
  base.y = mod(base.y - fallSpeed * t, uSpawnHeight);
  base.x += uWind.x * (1.0 - base.y / uSpawnHeight) * 0.55;
  base.z += uWind.z * (1.0 - base.y / uSpawnHeight) * 0.55;
  base.x = mod(base.x + uSpawnRadius, uSpawnRadius * 2.0) - uSpawnRadius;
  base.z = mod(base.z + uSpawnRadius, uSpawnRadius * 2.0) - uSpawnRadius;
  base += uCamera;

  float active = step(seed, uIntensity);
  vAlpha = active * uOpacity;
  vUv = aCorner;

  float width = 0.09;
  vec3 pos = base;
  pos += uRight * aCorner.x * width;
  // Only the bottom vertices stretch, so the drop is a motion-blurred streak.
  pos += uUp * (-aCorner.y * uDropLength * (1.0 + length(uWind) * 0.04));

  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
}
