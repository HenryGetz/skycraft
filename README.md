# Skycraft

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

- Vite + React 19 + TypeScript (strict)
- three.js / @react-three/fiber, z-up local frame, metres
- Custom volumetric cumulus pass (weather map × height profile × shape erosion,
  Beer-Lambert extinction with a two-tap sun march), evaluated at scene scale so
  individual clouds read whole
- Procedural ridges: the same noise runs in the terrain vertex shader and on the
  CPU for ground clearance

## Dev

```bash
pnpm install
pnpm dev        # http://localhost:5199
pnpm build      # typecheck + production build
```

## Deploy

Pushed to `main` builds and publishes through `.github/workflows/pages.yml`:

https://henrygetz.github.io/skycraft/

The workflow sets `GITHUB_ACTIONS=true` so Vite builds with the `/skycraft/`
base path.
