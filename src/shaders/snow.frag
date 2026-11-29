precision highp float;

uniform float uOpacity;
uniform vec3 uColor;

varying float vAlpha;
varying float vSize;

void main() {
  if (vAlpha < 0.01) discard;
  vec2 center = gl_PointCoord - 0.5;
  float dist = length(center);
  float alpha = smoothstep(0.5, 0.18, dist);
  float sparkle = max(sin(dist * 22.0 + vSize * 12.0) * 0.15, 0.0);
  gl_FragColor = vec4(uColor + sparkle, alpha * vAlpha * uOpacity);
}
