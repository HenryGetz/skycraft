# Changelog

## 0.6.1

- Cloud puffs: the atlas silhouettes are near-round for all four tiles (0.9-1.05
  width:height) with a wide alpha feather and a radial mask that takes alpha to
  exactly zero before the quad border, so no tile can show a straight edge. A
  spawn-time clamp keeps every puff between 0.85 and 1.45 width:height no matter
  what the blueprint asks for: diagonal ribbons and paper pancakes cannot be
  built out of round puffs.
- Clouds never sit on the ground: `spawn` clamps a bank to at least 55 m above
  the terrain height at its world position (the puff Z is group-relative, so the
  clearance check converts to world Z first).
- Cloud draw order: puffs are sorted back-to-front by camera depth every frame
  (insertion sort over <=20 puffs, no allocation) and written into instance
  slots in that order. The per-puff shading moved into the puff data so the
  permutation can never read a slot it already moved.
- Cloud palettes: cumulus and shear get a sky-blue base (#c7d9ef / #cfe0f2) under
  warm sunlit tops (#fffdf7 / #ffffff), stratus a deeper base (#9db8d8), storm
  towers a slate #3b4d63 body. Alpha per puff drops 0.6 -> 0.5 and puffs count
  15 -> 19 on cumulus, so a bank fuses into one mass instead of a wreath of
  separate blobs. The haze window moves from 880/620 m to 1500/1050 m: the old
  window flattened every bank inside the corridor into a white smear.
- Sky population: a wave now also seeds one far bank at 1.4-1.9 km, and the
  first frame spawns three staggered banks, so the field is populated out to the
  fog line instead of holding only the last 900 m of weather.
- Terrain: the height-backed normal stencil widens to two cells (one 29 m facet
  was narrower than the 90 m micro octave, so isolated facets flipped away from
  the sun); micro relief drops 4.5 -> 2.2 m for the same reason; the rock and
  crease bands widen (0.86-0.34) so a single cliff sliver no longer paints a
  dark diagonal streak across the meadow.
- Terrain colour: the forest mask drops to 0.4x the grain frequency (100-400 m
  woodland regions, mix 0.8 -> 0.62) - sampled at full rate its small end was
  the hard 20 m ink blots - and two additional taps at 20-50 m break the
  meadow up so the middle distance is not one poured green. Snow starts 150 m
  below the old band and is grain-modulated instead of a hard white cap.
- Water: the sea fades into the shared haze by ~4.6 km instead of staying teal
  under a fogged sky (an unfogged mid-range sea is what read as plastic).
- Nature: pines 800 -> 1400 (medium tier 800), broadleaf 110 -> 160, boulders
  200 -> 90 at a colour that no longer reads as a hole, in a 900 m half-width
  band instead of 1900 m so the same instance budget lands at four times the
  density. Boulder scatter drops 14% -> 5.5% of cells.

## 0.6.0

- Terrain field: one set of constants now generates both the JS height function
  and the GLSL that displaces the grid, so the shader can no longer disagree
  with the shoreline the trees are placed against (the last drift put forest
  50 m above the water the GPU drew). The field gains a third continental
  octave, an island envelope so land groups into archipelagos, ridged
  multifractal crests sharpened by `pow(range, 1.8)` and a 90 m micro octave.
  Measured across the five biomes: 61-84% dry, peaks 681-723 m, steep ground
  15-21%, shoreline under 0.4 m of relief limited to 0.1-0.3% of the tile.
- Terrain colour: heather/forest greens replace the olive grass ramp, stone is
  neutral grey-brown and appears where the ground is steeper than 0.72,
  valley floors and creases darken by up to 26%, snow shadows go blue-grey
  instead of white, sand is a sliver only on near-flat ground below 4 m, and
  the sun term carries real directional contrast against a sky-tinted ambient.
- Scenery: trees are 10-18 m pines (was 15-27 m), placed in clumps of three at
  a controlled per-row rate inside a 1.4 km band, so the canopy reads as
  woodland patches instead of evenly spaced individual plants. Budget: 800
  pines / 110 broadleaf / 200 boulders on the high tier.
- Terrain scrolling: the grid snaps to its 26 m step and carries the remainder
  in the mesh transform, with curvature taken from the post-transform world
  position. The surface now slides every frame instead of jumping a cell.
- Triangles: 332-403k down to 119.5k in clear weather (121k with rain): the
  water plane was 100k triangles for a flat sheet (224 -> 64 segments), the
  terrain grid is 160x160 at the same 26 m step, broadleaf canopies are one
  lobe, and the cloud pools are authored 80-triangle puffs.
- Clouds: hazard clouds are hand-written puff blueprints instead of random
  vertical stacks, so every secondary puff overlaps its core and nothing
  detaches into a floating disc. Aspect ratios: cumulus 2.2:1:1.4, stratus
  4:0.45:1.8, cumulonimbus a dark slate tower (#475569 body, #1e293b belly)
  with a wide anvil, shear a cool silver streak.
- iOS: long-press no longer raises the selection loupe. Non-passive
  touchstart/touchmove guards on the canvas cancel the gesture unless the
  touch lands on a button, and the selection/callout locks are global.
- Shaders: GLSL ES 3.0 reserves `sample` and `active`; the terrain, water and
  rain vertex shaders used both, which is why rain only failed to compile once
  the first storm arrived.
- Sky: a three-stop vertical gradient (horizon, mid, zenith) with authored
  palettes per weather family. Hue-sanitising is gone; fog colour is the
  horizon stop mixed 34% toward mid, never toward the zenith, which is what
  produced the olive and purple skies.
- Sun: a 150 s day drives elevation 70 -> 16 degrees and azimuth 180 -> 310,
  so golden hour is a low sun on the same single direction vector every
  system reads.
- Burner: the flat additive halo disc is gone; the flame is a two-shell lathe
  teardrop (3.4 m outer, 1.85 m core) with a warm interior rim inside the
  envelope mouth. Net one draw call less than before.
- Thermal wisps: closed glassy ring tubes became four open ribbons per column
  with edge and fresnel fades, so updrafts dissolve instead of showing their
  silhouette. Motes are larger, warmer and brighter.
- Lightning: three preallocated bolts, each a white core plus a wide blue glow
  ribbon with two flashes over 220 ms, jagged 16-point channel and two
  branches. Bolts start at the base of the nearest visible cumulonimbus and
  add no draw calls when idle.
- Storms: cumulonimbus are 10% larger, darker, and a third of storm towers
  spawn as clusters of three; camera micro-shake follows the flash.
- Verified headless (SwiftShader, DPR 2): screenshots of clear, golden hour,
  storm and rain; draw calls and triangle count recorded below in the run log.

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
