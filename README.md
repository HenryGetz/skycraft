# Skycraft

A mobile-first 3D endless runner. You pilot a hot air balloon through an endless
sky corridor: swipe to weave between sculpted cumulus, duck under stratus shelves,
and stay clear of the anvil of a cumulonimbus.

## Controls

| Gesture | Action |
| --- | --- |
| Swipe left / right | Step the balloon sideways across the corridor |
| Swipe up | Climb a band (burner) |
| Swipe down | Vent and sink |
| Arrow keys / WASD | Desktop fallback |
| Esc | Pause |

## Stack

- Vite + React 19 + TypeScript (strict)
- three.js / @react-three/fiber, z-up local frame, metres
- No backend: the run state lives in `src/state/runStore.ts`, best distance in `localStorage`

## Structure

```
src/game/      simulation: corridor bounds, cloud field, obstacle hand-off, runner physics
src/scene/     R3F world: sky dome, terrain, cloud field, balloon + camera rig
src/state/     run store (single source of truth for HUD and engine)
src/ui/        in-run HUD, pause modal, game over card
```

## Development

```sh
pnpm install
pnpm dev        # http://localhost:5199
pnpm build      # typecheck + production bundle
pnpm preview    # serve dist on :4173
```

## Deploy

Pushes to `main` build and publish to GitHub Pages via
`.github/workflows/pages.yml`. The site is served from
https://henrygetz.github.io/skycraft/ — the workflow sets `GITHUB_ACTIONS=true`
so Vite builds with the `/skycraft/` base path.
