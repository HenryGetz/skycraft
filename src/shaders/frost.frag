// Edge frost: crystalline vignette that grows with the debuff.

float frostHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float frostNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(frostHash(i), frostHash(i + vec2(1.0, 0.0)), f.x),
             mix(frostHash(i + vec2(0.0, 1.0)), frostHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec4 frost(vec4 color, vec2 uv, float intensity, float time) {
  if (intensity < 0.01) return color;
  vec2 p = uv - 0.5;
  float vignette = smoothstep(0.28, 0.72, length(p));
  float crystals = frostNoise(uv * 42.0 + time * 0.03) * frostNoise(uv * 7.0 - time * 0.01);
  float mask = clamp(vignette * (0.55 + crystals * 1.4) * intensity, 0.0, 0.9);
  vec3 ice = vec3(0.78, 0.88, 0.98);
  color.rgb = mix(color.rgb, ice, mask);
  return color;
}
