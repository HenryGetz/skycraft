# Cloud Studies

A mobile-first 3D flight over an endless procedural landscape. You pilot a hot
air balloon with your thumb: drag anywhere and the balloon follows, while the
ground scrolls beneath and the speed keeps climbing.

## Controls

| Gesture | Action |
| --- | --- |
| Drag horizontally | The balloon tracks your thumb across the corridor |
| Drag up / down | Climb or descend; the balloon always clears the ridges below it |
| Arrow keys / WASD | Desktop fallback |
| Esc | Pause |

## Stack

- Vite + TypeScript (strict), vanilla DOM HUD, no UI framework
- three.js; direct-to-canvas rendering only: MSAA in the default framebuffer,
  ACES tone mapping, full device pixel ratio, no composer and no ping-pong
- Terrain: one 5200 m grid, 200x200 segments (26 m step), snapped to the
  camera, all relief computed in the vertex shader from a shared procedural
  field (`TerrainField.ts` is the TS mirror used by gameplay). Per-biome
  palettes cross-fade in the shader; the screen cost is a single draw call and
  one grain tap from the shared cloud atlas
- Sky: one full-screen quad. Analytic gradient, sun glow, horizon haze in the
  terrain's own fog colour, and a two-tap cloud deck sampled from a pre-baked
  noise atlas; nothing marches per pixel
- Water: one plane, depth-driven turquoise-to-deep tint, shoreline foam and one
  ripple-atlas tap
- Scenery: instanced pines, broadleafs and boulders in a camera-following
  window, one draw call per species
- Obstacle clouds: four archetype pools drawn with four instanced meshes total,
  soft half-lambert + sky-bounce + rim + distance haze in the shader, spherical
  hitboxes inside the silhouettes
- Pre-baked atlases (`NoiseTexture.ts`) for clouds, ripples and the turbulence
  the balloon rides on: generated once at boot, three textures total
## Dev

```bash
pnpm install
pnpm dev        # http://localhost:5199
pnpm build      # typecheck + production build
```

## Deploy

Pushed to `main` builds and publishes through `.github/workflows/pages.yml`:

https://henrygetz.github.io/cloudstudies/

The workflow sets `GITHUB_ACTIONS=true` so Vite builds with the `/cloudstudies/`
base path.
