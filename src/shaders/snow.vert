// Snow flakes: GPU points that flutter and wrap around the camera.
uniform float uTime;
uniform float uIntensity;
uniform vec3 uWind;
uniform float uGravity;
uniform float uSpawnHeight;
uniform float uSpawnRadius;
uniform float uFlutterAmp;
uniform float uPointSize;
uniform float uPixelRatio;
uniform float uSpeed;
uniform vec3 uCamera;

attribute vec3 aSeed; // seed, phase, size

varying float vAlpha;
varying float vSize;

void main() {
  float seed = aSeed.x;
  float phase = aSeed.y;
  float sizeVar = aSeed.z;

  vec3 pos = position;
  float fallSpeed = uGravity * (0.6 + seed * 0.8);
  float t = uTime + phase * 9.0;
  // Straddle the camera vertically; [0, height] floated the whole field above it.
  float wrapped = mod(pos.y - fallSpeed * t, uSpawnHeight);
  pos.y = wrapped - uSpawnHeight * 0.5;

  float flutter = sin(t * (1.5 + seed * 2.0) + phase) * uFlutterAmp;
  float flutter2 = cos(t * (1.0 + seed * 1.5) + phase * 2.0) * uFlutterAmp * 0.7;
  // The balloon outruns the flake field, so snow streaks backwards past the
  // camera at the corridor's forward speed instead of hanging in place.
  pos.x += flutter + uWind.x * (1.0 - wrapped / uSpawnHeight) * 0.85;
  pos.z += flutter2 + (uWind.z - uSpeed * 0.9) * t * 0.5;
  pos.x = mod(pos.x + uSpawnRadius, uSpawnRadius * 2.0) - uSpawnRadius;
  pos.z = mod(pos.z + uSpawnRadius, uSpawnRadius * 2.0) - uSpawnRadius;
  pos += uCamera;

  vAlpha = step(seed, uIntensity) * 0.85 * smoothstep(uSpawnRadius, uSpawnRadius * 0.5, length(pos.xz - uCamera.xz));
  vSize = sizeVar;

  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  // Metres-to-pixels with a hard cap: never a bokeh orb bigger than a basket.
  float px = uPointSize * sizeVar * uPixelRatio * (22.0 / max(2.0, -mv.z));
  gl_PointSize = clamp(px, 1.0, 6.0 * uPixelRatio);
}
