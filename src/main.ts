import './styles.css'
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  MathUtils,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer
} from 'three'

import { SkyPipeline } from './atmosphere/SkyPipeline'
import { AudioEngine } from './audio/AudioEngine'
import { SkimTrail } from './fx/SkimTrail'
import { Thermals } from './fx/Thermals'
import { ALTITUDE_MAX, BAND_HIGH_AT, BAND_MID_AT, BalloonController } from './gameplay/BalloonController'
import { BalloonMesh } from './gameplay/BalloonMesh'
import { Controls } from './gameplay/Controls'
import { ObstacleCloudPool } from './gameplay/ObstacleCloudPool'
import { MistOverlay } from './ui/MistOverlay'
import { WaveSpawner } from './gameplay/WaveSpawner'
import { HudOverlay } from './ui/HudOverlay'
import { PauseModal } from './ui/PauseModal'
import { PrewarmLoader } from './ui/PrewarmLoader'
import { createCloudTexture, createRippleTexture } from './world/NoiseTexture'
import { PrecipitationSystem } from './weather/PrecipitationSystem'
import { WeatherStateMachine, biomeSky } from './weather/WeatherStateMachine'
import { readUnlocked, speedFor, unlockBiome, weatherAt } from './world/BiomeProgression'
import { blendedBiomeAt } from './world/BiomeBlend'
import { Birds } from './world/Birds'
import { InstancedNature } from './world/InstancedNature'
import { SEA_LEVEL, biomeStageAt, terrainHeight, type BiomeStage } from './world/TerrainField'
import { TerrainStrips } from './world/TerrainStrips'
import { WaterPlane } from './world/WaterPlane'
import { HorizonSea } from './world/HorizonSea'
import type { GraphicsTier, WeatherStateId } from './types'

const BEST_KEY = 'skycraft.best'
const SUN_DIRECTION = new Vector3(-0.5, 0.79, 0.36).normalize()

async function boot(): Promise<void> {
  const app = document.getElementById('app')
  if (app == null) throw new Error('missing #app')

  const loader = new PrewarmLoader(document.body)
  loader.progress(0.1, 'opening the throttle')

  const tier = detectTier()

  // Direct-to-canvas rendering only: MSAA in the default framebuffer, ACES tone
  // mapping, full native device pixel ratio. The adaptive trim below is the only
  // thing allowed to lower the backing store, and it never climbs back.
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: false })
  let pixelRatio = window.devicePixelRatio || 1
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setClearColor(new Color('#cfe6f7'))
  app.appendChild(renderer.domElement)
  renderer.domElement.style.touchAction = 'none'
  lockTouchSelection(app, renderer.domElement)

  const scene = new Scene()
  // The terrain disc reaches 7 km; the far plane has to clear it with margin.
  const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 12000)
  camera.position.set(0, 511, 95)

  const sun = new DirectionalLight('#fff1dd', 3)
  sun.position.copy(SUN_DIRECTION).multiplyScalar(4000)
  const hemi = new HemisphereLight('#cfe4ff', '#4c4a38', 1.4)
  scene.add(sun, hemi)

  const best = readBest()
  const cloudAtlas = createCloudTexture()
  const rippleAtlas = createRippleTexture()
  loader.progress(0.3, 'raising the ridgelines')

  const terrain = new TerrainStrips(cloudAtlas)
  for (const strip of terrain.meshes) scene.add(strip)
  const water = new WaterPlane(rippleAtlas)
  scene.add(water.mesh)
  const horizonSea = new HorizonSea()
  scene.add(horizonSea.mesh)
  const sky = new SkyPipeline(cloudAtlas)
  scene.add(sky.mesh)

  const balloon = new BalloonMesh()
  scene.add(balloon.group)

  const controls = new Controls(renderer.domElement, () => undefined, tier)
  const sampleHeight = (x: number, worldZ: number): number => terrainHeight(x, worldZ)
  const controller = new BalloonController(
    controls,
    {
      sampleGround: sampleHeight,
      worldZ: () => -controller.state.distance,
      onBurner: () => undefined,
      seaLevel: () => SEA_LEVEL,
      onRecover: () => hud.showToast('envelope stitched \u2014 full handling restored', 2.6),
      onImpact: fatal => {
        if (fatal) hud.showToast('balloon popped', 2.2)
      }
    },
    best,
    tier
  )
  camera.position.set(0, controller.state.altitude + 11, 95)
  loader.progress(0.55, 'seeding the clouds')

  const weather = new WeatherStateMachine('clear')
  const audio = new AudioEngine()
  const precipitation = new PrecipitationSystem(tier, scene)
  const pool = new ObstacleCloudPool(tier)
  scene.add(pool.group)

  const skimTrail = new SkimTrail()
  scene.add(skimTrail.points)
  const thermals = new Thermals(tier)
  scene.add(thermals.group)
  let nature = new InstancedNature(tier)
  scene.add(nature.group)
  const birds = new Birds(tier)
  scene.add(birds.group)

  const spawner = new WaveSpawner(pool, controller, {
    onHit: () => undefined,
    onNearMiss: () => undefined,
    flash: () => undefined
  })

  const mist = new MistOverlay(app)
  const hud = new HudOverlay(app)
  const perfBadge = document.createElement('div')
  perfBadge.className = 'perf-badge'
  app.appendChild(perfBadge)
  let showPerf = true
  const setPerfVisible = (next: boolean): void => {
    showPerf = next
    perfBadge.style.display = next ? '' : 'none'
  }

  const unlocked = readUnlocked()
  const pause = new PauseModal(
    app,
    {
      onResume: () => setPaused(false),
      onRestart: () => restart(),
      onTier: next => {
        if (next === controller.state.tier) return
        controller.state.tier = next
        applyTier(renderer, next)
        scene.remove(nature.group)
        nature.dispose()
        nature = new InstancedNature(next)
        scene.add(nature.group)
        pause.setTier(next)
      },
      onMute: muted => {
        controller.state.muted = muted
        audio.setMuted(muted)
      },
      onPerf: next => setPerfVisible(next)
    },
    tier
  )
  pause.setBiomes(unlocked)

  let paused = false
  let elapsed = 0
  let currentBiome = blendedBiomeAt(0)
  let visibleBiome = currentBiome
  let lastBlendDistance = -Infinity
  let stage: BiomeStage = biomeStageAt(0)

  const setPaused = (next: boolean): void => {
    paused = next
    controller.state.paused = next
    pause.setVisible(next)
    hud.setPaused(next)
    if (!next) hud.showToast('', 0)
  }

  const restart = (): void => {
    controller.reset()
    spawner.reset()
    mist.reset()
    elapsed = 0
    currentBiome = blendedBiomeAt(0)
    visibleBiome = currentBiome
    lastBlendDistance = -Infinity
    stage = biomeStageAt(0)
    unlocked.length = 0
    unlocked.push(...readUnlocked())
    pause.setBiomes(unlocked)
    setPaused(false)
  }

  hud.setWindBands([
    { from: BAND_HIGH_AT, to: ALTITUDE_MAX, label: 'high', tailwind: 1.18 },
    { from: BAND_MID_AT, to: BAND_HIGH_AT, label: 'mid', tailwind: 1 },
    { from: 0, to: BAND_MID_AT, label: 'low', tailwind: 0.94 }
  ])
  hud.pauseButton.addEventListener('click', () => setPaused(!paused))
  window.addEventListener('keydown', event => {
    if (event.code === 'Escape' || event.code === 'KeyP') {
      setPaused(!paused)
    }
  })
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })

  loader.progress(0.85, 'warming the burners')
  const weatherState: { id: WeatherStateId } = { id: 'clear' }
  let last = performance.now()
  let savedBest = best
  const look = new Vector3()
  const cameraTarget = new Vector3(0, 0, 0)
  const strikeOrigin = new Vector3()
  let lastTelegraph = 0
  const terrainAtmosphere = {
    sunDirection: SUN_DIRECTION,
    sunColor: new Color('#fff1dd'),
    sunIntensity: 1.1,
    ambient: 0.5,
    fogColor: new Color('#cbd8e4'),
    fogDensity: 0.0002
  }
  let smoothedFov = 60

  const simulate = (dt: number): void => {
    elapsed += dt

    // One 150 s day. Golden hour is a real low sun (16 deg elevation, azimuth
    // 310) rather than a yellow filter: every consumer reads this one vector,
    // so the clouds, water, terrain and lightning all agree where the light is.
    const day = (elapsed % 150) / 150
    const golden = MathUtils.smoothstep(day, 0.55, 0.72) * (1 - MathUtils.smoothstep(day, 0.88, 1))
    const elevation = MathUtils.degToRad(70 - 54 * golden)
    const azimuth = MathUtils.degToRad(180 + 130 * golden)
    SUN_DIRECTION.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(azimuth) * Math.cos(elevation)
    )
    sun.position.copy(SUN_DIRECTION).multiplyScalar(4000)

    // Weather and biome bookkeeping: climate changes arrive over a 600 m band,
    // and the terrain shader cross-fades the palettes with them.
    const biome = blendedBiomeAt(controller.state.distance)
    const crossed = biome.id !== currentBiome.id
    if (crossed || Math.abs(controller.state.distance - lastBlendDistance) >= 120) {
      currentBiome = biome
      controller.state.biome = biome.id
      lastBlendDistance = controller.state.distance
      stage = biomeStageAt(controller.state.distance)
      unlockBiome(biome.id)
      if (crossed && biome.id !== visibleBiome.id) {
        visibleBiome = biome
        hud.showToast(biome.blurb)
        unlocked.length = 0
        unlocked.push(...readUnlocked())
        pause.setBiomes(unlocked)
      }
    }

    const worldZ = -controller.state.distance
    const nextWeather = weatherAt(currentBiome, controller.state.distance, elapsed)
    if (nextWeather !== weatherState.id) {
      weatherState.id = nextWeather
      weather.setState(nextWeather)
    }
    weather.update(dt, currentBiome.fog, golden, biomeSky(currentBiome.id))

    const thermalIntensity = MathUtils.clamp(1 - weather.params.rain * 1.4 - weather.params.snow * 0.8, 0, 1)
    thermals.update(dt, elapsed, camera, worldZ, sampleHeight, SEA_LEVEL, thermalIntensity)
    const updraft = thermals.liftAt(controller.state.lateral, worldZ, controller.state.altitude)
    if (updraft > 0.05) controller.state.boost = Math.max(controller.state.boost, 0.12 + updraft * 0.5)

    controller.update(dt, weather.params, speedFor(controller.state.distance))
    spawner.update(dt, weather.params)
    balloon.group.position.set(controller.state.lateral, controller.state.altitude, worldZ)
    const bank = MathUtils.clamp(-controller.lateralSpeed * 0.0032, -0.087, 0.087)
    const pitch = MathUtils.clamp(-controller.state.climb * 0.004, -0.055, 0.055)
    balloon.setBank(bank, pitch)
    balloon.update(controller.state.burner, elapsed, 0, dt, controller.state.speed)
    balloon.setCondition(controller.state.condition === 'damaged', controller.state.ice)

    const groundY = controller.state.altitude - controller.clearance
    skimTrail.update(dt, camera, controller.state.skim, controller.skimSurface, controller.state.lateral, groundY, worldZ, controller.state.speed)

    // Camera: anchored chase rig with a spring-damped altitude follow.
    cameraTarget.set(0, controller.state.altitude + 11, worldZ + 95)
    camera.position.lerp(cameraTarget, 1 - Math.exp(-6 * dt))
    look.set(0, controller.state.altitude + 24, worldZ - 170)
    camera.lookAt(look)
    const turbulence = controller.turbulence
    if (turbulence > 0.02) {
      camera.position.x += Math.sin(elapsed * 21) * turbulence * 0.6
      camera.position.y += Math.cos(elapsed * 27) * turbulence * 0.5
    }
    // A strike shakes the rig for a couple of frames; one-frame lag is fine.
    const shake = precipitation.shakeLevel
    if (shake > 0.01) {
      camera.position.x += Math.sin(elapsed * 91) * shake * 0.5
      camera.position.y += Math.sin(elapsed * 137 + 1.7) * shake * 0.35
    }
    const targetFov = 60 + Math.min(10, (controller.state.speed - 34) * 0.11)
    smoothedFov = MathUtils.damp(smoothedFov, targetFov, 1.6, dt)
    if (Math.abs(camera.fov - smoothedFov) > 0.01) {
      camera.fov = smoothedFov
      camera.updateProjectionMatrix()
    }

    // Strike flash is brightness only: the lights get a short white pulse and
    // never change hue, so no flash can tint the frame.
    const flashPulse = precipitation.flashLevel
    sun.intensity = weather.params.sunIntensity * 4.6 * (1 + flashPulse * 0.55)
    hemi.intensity = weather.params.ambientIntensity * 1.15 * (1 + flashPulse * 0.35)
    hemi.color.setHex(weather.params.zenithColor)
    hemi.groundColor.setHex(weather.params.fogColor)

    terrainAtmosphere.sunIntensity = 0.55 + weather.params.sunIntensity * 0.55
    terrainAtmosphere.ambient = 0.28 + weather.params.ambientIntensity * 0.55
    terrainAtmosphere.fogColor.setHex(weather.params.fogColor)
    // Weather densities are authored for a ~1.5 km sight line; scale them to
    // a 3.6 km tile so clear air stays readable and storms still close in.
    terrainAtmosphere.fogDensity = 0.0001 + weather.params.fogDensity * 0.12

    terrain.update(camera, stage, terrainAtmosphere, SEA_LEVEL)
    water.setAtmosphere(
      SUN_DIRECTION,
      terrainAtmosphere.sunColor,
      terrainAtmosphere.sunIntensity,
      terrainAtmosphere.ambient,
      terrainAtmosphere.fogColor,
      terrainAtmosphere.fogDensity
    )
    water.update(camera, elapsed)
    horizonSea.update(camera)
    horizonSea.setAtmosphere(terrainAtmosphere.fogColor, terrainAtmosphere.fogDensity)
    sky.update(camera, weather.params, elapsed, flashPulse)
    nature.update(dt, camera, currentBiome.id)
    birds.update(dt, elapsed, camera, worldZ)
    pool.group.position.z = worldZ
    // Bolts leave the cloud that is actually in front of the player.
    if (pool.stormBase(camera, strikeOrigin)) precipitation.setStrikeOrigin(strikeOrigin)
    else precipitation.setStrikeOrigin(null)
    precipitation.update(dt, elapsed, weather.params, camera, renderer.getPixelRatio(), controller.state.speed)
    audio.update(controller.state.speed, controller.state.burner, controller.state.altitude)
    pool.update(camera, {
      flash: flashPulse,
      fogColor: weather.params.fogColor,
      fogDensity: terrainAtmosphere.fogDensity,
      storm: weather.params.skyDarkness,
      charge: precipitation.telegraphLevel
    })
    mist.set(spawner.interior.depth, spawner.interior.storm)
    // A bolt that lands on the balloon is the second way a storm can cost an
    // envelope point. The telegraph already warned the player for 1.5 s.
    if (precipitation.telegraphLevel === 0 && lastTelegraph > 0) {
      const bolt = precipitation.strikeTarget
      const dx = bolt.x - controller.state.lateral
      const dz = bolt.z - worldZ
      const dy = bolt.y - controller.state.altitude
      if (dx * dx + dy * dy + dz * dz < 90 * 90) controller.enterCloud()
    }
    lastTelegraph = precipitation.telegraphLevel

    hud.update(controller.state.distance, Math.max(controller.state.best, controller.state.distance), controller.state.altitude, dt)
    hud.setMultiplier(controller.state.multiplier)
    if (controller.state.crashed) {
      hud.showToast('Envelope shredded \u2014 new run', 2.4)
      restart()
    }
    const best = Math.round(controller.state.distance)
    if (best > controller.state.best) {
      controller.state.best = best
      if (best - savedBest >= 50) {
        savedBest = best
        try {
          window.localStorage.setItem(BEST_KEY, String(best))
        } catch {
          // private mode
        }
      }
    }
  }

  const render = (): void => {
    renderer.render(scene, camera)
    if (showPerf) {
      const info = renderer.info.render
      perfBadge.textContent = `${fps.toFixed(0)} fps \u00b7 ${info.calls} calls \u00b7 ${(info.triangles / 1000).toFixed(0)}k tris`
    }
  }

  // Device-QA handle: the lead triggers weather and spawns test clouds from
  // Safari's console, so it ships in production builds too.
  let cpuMs = 0
  let renderMs = 0
  let fps = 60
  ;(window as unknown as { __sky?: unknown }).__sky = {
    pool,
    spawner,
    controller,
    camera,
    scene,
    renderer,
    weather,
    precipitation,
    terrain,
    water,
    controls,
    sky,
    pause,
    thermals,
    nature,
    birds,
    skimTrail,
    perfBadge,
    setPerfVisible,
    /** QA: fire a bolt now, from the tallest tower ahead. */
    strike: () => precipitation.strikeNow(),
    /** QA: jump the 150 s day clock, 0 = noon, 0.65 = golden hour. */
    setDay: (fraction: number) => {
      elapsed = fraction * 150
    },
    /** Exponential average of the per-frame simulation cost, milliseconds. */
    get cpuMs() {
      return cpuMs
    },
    /** Exponential average of the frame cost after simulation, milliseconds. */
    get renderMs() {
      return renderMs
    },
    get fps() {
      return fps
    }
  }

  await loader.done()

  // Adaptive resolution: if the frame cost stays above 22 ms for ~2 s, drop the
  // backing store one rung. Never climbs back, so quality cannot oscillate.
  let slowFrames = 0
  const trimResolution = (frame: number): void => {
    slowFrames = frame > 1 / 45 ? slowFrames + 1 : Math.max(0, slowFrames - 2)
    if (slowFrames < 120 || pixelRatio <= 0.75) return
    pixelRatio = Math.max(0.75, pixelRatio - 0.25)
    renderer.setPixelRatio(pixelRatio)
    slowFrames = 0
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now()
    const frame = Math.min(0.1, (now - last) / 1000)
    last = now
    fps += (1 / Math.max(frame, 1e-3) - fps) * 0.08
    trimResolution(frame)
    const before = performance.now()
    if (!paused) simulate(Math.min(frame, 0.05))
    const simulatedAt = performance.now()
    render()
    const drawnAt = performance.now()
    cpuMs += (simulatedAt - before - cpuMs) * 0.1
    renderMs += (drawnAt - simulatedAt - renderMs) * 0.1
  })
}

/**
 * iOS Safari raises the text-selection magnifying loupe on a long press unless
 * `touchstart` is cancelled. `user-select: none` alone does not do it, and the
 * listener has to be non-passive. Buttons and modal controls are left alone so
 * the HUD keeps working.
 */
function lockTouchSelection(container: HTMLElement, canvas: HTMLCanvasElement): void {
  const interactive = 'button, [role="button"], input, a, label, select, textarea'
  const guard = (event: TouchEvent): void => {
    const target = event.target as Element | null
    if (target !== null && target.closest(interactive) !== null) return
    event.preventDefault()
  }
  for (const node of [container, canvas]) {
    node.addEventListener('touchstart', guard, { passive: false })
    node.addEventListener('touchmove', guard, { passive: false })
    node.addEventListener('contextmenu', event => event.preventDefault())
    node.addEventListener('selectstart', event => event.preventDefault())
  }
  document.addEventListener('gesturestart', event => event.preventDefault())
}

function detectTier(): GraphicsTier {
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  return coarse || mobile ? 'medium' : 'high'
}

function applyTier(renderer: WebGLRenderer, _tier: GraphicsTier): void {
  // The tier switch changes scenery density, never the fill of the frame:
  // resolution stays at the full native backing store.
  renderer.setPixelRatio(window.devicePixelRatio || 1)
  renderer.setSize(window.innerWidth, window.innerHeight)
}

function readBest(): number {
  try {
    return Number(window.localStorage.getItem(BEST_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

boot().catch((error: unknown) => {
  console.error(error)
  const label = document.createElement('div')
  label.className = 'boot-error'
  label.textContent = error instanceof Error ? error.message : String(error)
  document.body.appendChild(label)
})
