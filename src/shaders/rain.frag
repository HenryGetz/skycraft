precision highp float;

uniform float uOpacity;
uniform vec3 uColor;

varying float vAlpha;
varying vec2 vUv;

void main() {
  if (vAlpha < 0.01) discard;
  // Soft edges across the streak, brighter at the head of the drop.
  float edge = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
  gl_FragColor = vec4(uColor, vAlpha * edge * uOpacity);
}
