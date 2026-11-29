// Sandstorm motes: swirling GPU points around the camera.
uniform float uTime;
uniform vec3 uWind;
uniform float uPointSize;
uniform float uPixelRatio;
uniform vec3 uCamera;
uniform float uRadius;
uniform float uHeight;
uniform float uSpeed;

attribute float aSeed;

varying float vAlpha;

void main() {
  vec3 pos = position;
  float t = uTime + aSeed * 20.0;
  pos.x += uWind.x * t * 0.3 + sin(t * 2.0 + aSeed * 6.28) * 2.5;
  pos.z += (uWind.z - uSpeed * 0.85) * t * 0.3 + cos(t * 1.5 + aSeed * 6.28) * 2.5;
  pos.y += sin(t * 3.0 + aSeed * 10.0) * 1.5;
  pos.x = mod(pos.x + uRadius, uRadius * 2.0) - uRadius;
  pos.z = mod(pos.z + uRadius, uRadius * 2.0) - uRadius;
  pos.y = mod(pos.y, uHeight);
  pos += uCamera;

  vAlpha = 0.25 + aSeed * 0.3;
  vec4 mv = viewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPointSize * uPixelRatio * (22.0 / max(2.0, -mv.z)), 1.0, 5.0 * uPixelRatio);
}
