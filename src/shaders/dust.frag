precision highp float;

uniform vec3 uDustColor;
uniform float uOpacity;

varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float alpha = smoothstep(0.5, 0.15, d);
  gl_FragColor = vec4(uDustColor, alpha * vAlpha * uOpacity);
}
