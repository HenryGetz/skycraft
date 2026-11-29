# Changelog

## 0.5.0

- Terrain field: the dry side of the land mask now rises to 70 m instead of
  20 m, the ridge term keeps full amplitude inside it and the domain warp runs
  at half strength. Measured over the five biomes: 57-83% of the tile is dry
  land, median land height 50-183 m, peaks near 630 m, and slopes steeper than
  45 degrees fall to 14-19% of the surface.
- Terrain colour: palette bands follow that height distribution (turf from 9 m,
  forest from 28 m, stone from 180 m, high stone from 520 m), sand survives only
  on gentle shores, and sand/dune albedo drops a quarter so beaches stop blowing
  out under ACES.
- Snow: the line moves from 1.05x to 1.24x the biome height scale with a 55 m
  fade, so peaks carry caps instead of the top third of every dome.
- Horizon: the hard fog ramp that dissolved the outer 400 m of the grid is now
  a 100 m fade, the sky's haze band matches the terrain fog colour exactly, and
  the cloud deck stops below 3 degrees of elevation. The world edge no longer
  reads as a white shelf and the deck no longer fills the horizon as a sheet.
- Water: the shallow tint resolves to deep blue within 60 m of depth, and
  shoreline foam is limited to the actual surf line instead of painting every
  shelf white.
- Noise atlas: the wisp octaves wrapped at twice their lattice period, which
  painted a hard vertical seam through the deck clouds.
- Scenery: boulders are 2.5-7 m wide and stone-coloured (they were 4-13 m and
  near-white, reading as cards on the ridges).
- Verified headless (SwiftShader, 2943x1839 canvas, DPR 3): 21 draw calls,
  360k triangles, 19-30 fps, no console or shader errors.

## 0.4.0

- Rendering: the composer, its post-processing passes and the high-tier screen
  weather effect are gone. The scene renders once to the canvas with MSAA and
  ACES tone mapping at full device pixel ratio; a wave frame is 20 draw calls
  and 235k triangles.
- Terrain: `procedural-terrains` is replaced by a shared procedural field
  (`TerrainField.ts`, TypeScript + a GLSL mirror) evaluated once per vertex in a
  camera-snapped 150x150 grid. Biome palettes cross-fade inside the shader, and
  the ground is one draw call with no textures.
- Sky: `CloudDeck`, `SkyDome` and `SkyGradient` collapse into one full-screen
  quad with an analytic gradient and a two-tap cloud deck from the cloud atlas.
- Scenery: pines, broadleafs and boulders are three instanced draws that stream
  a camera-following window; thermals, birds and the skim trail each stay at one
  or two draws.
- Water: one plane with depth-driven colour, shoreline foam and a single ripple
  atlas tap, sharing the terrain fog so the seam never shows.
- Palette bug: terrain palette uniforms were uploaded under the wrong names,
  which left every mountain at the shader's default albedo.
- HUD: the score block carries a soft shadow over bright cumulus; the pause
  sheet gains a performance-badge toggle, and the badge reports fps, draw calls
  and triangles.
- Scenery tier switch now rebuilds the instanced nature window instead of
  pretending to change quality.

## 0.3.0

- Rendering: the default tier renders the scene directly (MSAA + ACES tone
  mapping) instead of through the composer; full device pixel ratio on both
  tiers; the composer path keeps the neutral tone map for the high tier.
- Clouds: obstacle clouds are one merged lobe geometry per archetype with a
  soft half-lambert, sky-bounce and rim shader plus distance haze — one draw
  call per cloud. The cloud deck is an analytic three-octave FBM layer,
  replacing the raymarch loop.
- Scenery: pines and boulders now stream in row rings behind a cursor. At most
  48 grid cells and 48 `sampleHeight()` calls per frame, slots recycled as rows
  leave the band, nothing re-evaluated per frame. Trees only grow above the
  shoreline margin.
- Sky: the gradient dome is 64x40 vertices, removing the banding on the
  horizon ramp.
- Telemetry: `__sky.cpuMs` (simulation) and `__sky.renderMs` (submission) as
  exponential averages.

## 0.2.0

- Engine rewrite off React: vanilla TypeScript app, DOM HUD, `postprocessing`
  composer.
- World: infinite streamed terrain from `procedural-terrains`, per-biome
  palettes and a weather state machine shared by clouds, precipitation and
  screen FX.
- Balloon flight model: thumb steering, burner/vent trimming, ground clearance,
  frost debuff, wind shear.
- Obstacle waves with a guaranteed open lane; distance score and best run.
- Pause sheet with graphics tier switch, mute, restart and biome badges.
- Boot veil that warms terrain chunks and shaders before the first frame.

## 0.1.0

- First playable: React three-fiber cloud studies scene.
