// Screen-space droplets: refraction-ish smudges plus a few bright beads.
//
// IMPORTANT: every operation here scales all three channels together. An
// earlier revision multiplied only the red channel (a "lens" hack), which
// shifted the whole frame toward green/teal as soon as the storm wetness
// ramped up, and the blue bead highlights on top of that read as magenta.
// Never split channels in a full-screen pass.

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec2 dropletOffset(vec2 uv, float intensity, float time) {
  vec2 cell = uv * vec2(28.0, 44.0);
  vec2 id = floor(cell);
  vec2 local = fract(cell) - 0.5;
  float seed = hash(id);
  float live = step(0.62, seed) * intensity;
  vec2 slide = vec2(0.0, -time * (0.02 + seed * 0.05));
  local.y -= slide.y * 10.0;
  float radius = 0.16 + seed * 0.18;
  float body = smoothstep(radius, radius * 0.3, length(local * vec2(1.0, 1.25)));
  return normalize(local + 0.0001) * body * live * 0.012;
}

vec4 wetLens(vec4 color, vec2 uv, float intensity, float time) {
  if (intensity < 0.01) return color;
  vec2 offset = dropletOffset(uv, intensity, time);
  float smear = clamp(length(offset) * 14.0, 0.0, 0.35) * intensity;
  float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  // Drizzle veil: desaturate very slightly and cool the tint uniformly.
  color.rgb = mix(color.rgb, vec3(luma) * vec3(0.97, 0.99, 1.02), smear);

  // Bead highlights stay cool-white so they can never tint the frame.
  float beads = noise(uv * vec2(60.0, 90.0) + time * 0.1);
  float highlights = smoothstep(0.78, 0.99, beads) * intensity;
  color.rgb += vec3(0.88, 0.93, 1.0) * highlights * 0.22;

  color.rgb *= 1.0 - intensity * 0.1;
  return vec4(clamp(color.rgb, vec3(0.0), vec3(24.0)), color.a);
}
