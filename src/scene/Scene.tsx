import {
  AerialPerspective,
  Atmosphere,
  type AtmosphereApi
} from '@takram/three-atmosphere/r3f'
import { CloudLayer, Clouds } from '@takram/three-clouds/r3f'
import { useFrame, useThree } from '@react-three/fiber'
import { EffectComposer, SMAA, ToneMapping } from '@react-three/postprocessing'
import { Ellipsoid, Geodetic, radians } from '@takram/three-geospatial'
import { ToneMappingMode } from 'postprocessing'
import { useEffect, useRef, type RefObject } from 'react'
import { Group, Matrix4, Vector3 } from 'three'

import { flightStore } from '../state/flightStore'
import type {
  CameraMode,
  CloudPreset,
  FlightRuntime,
  FlightSnapshot,
  Quality
} from '../types'
import { Balloon } from './Balloon'
import { StormFx } from '../fx/Storm'
import { World } from './World'

const SCENE_DATE = Date.UTC(2025, 7, 15, 15, 30, 0)
const LONGITUDE = 30
const LATITUDE = 35.5

const ORIGIN = new Geodetic(
  radians(LONGITUDE),
  radians(LATITUDE)
).toECEF(new Vector3())
const ENU = Ellipsoid.WGS84.getEastNorthUpFrame(ORIGIN, new Matrix4())

const cameraTarget = new Vector3()

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt))
}

function createRuntime(preset: CloudPreset, still: boolean): FlightRuntime {
  return {
    east: 0,
    north: 0,
    altitude: preset.startM,
    heading: 0,
    bank: 0,
    pitch: 0,
    speed: still ? 0 : 30,
    targetAltitude: null,
    strikeTimer: 3.2,
    still,
    altitudeM: preset.startM,
    altitudeFt: preset.startM * 3.28084,
    headingDeg: 0,
    inCloud: 0,
    storm: 0,
    windMps: preset.windMps,
    fps: 0,
    flashKey: 0,
    lightning: 0
  }
}

interface SceneProps {
  preset: CloudPreset
  quality: Quality
  cameraMode: CameraMode
  still: boolean
}

export function Scene({ preset, quality, cameraMode, still }: SceneProps) {
  const atmosphereRef = useRef<AtmosphereApi>(null)
  const balloonRef = useRef<Group>(null)
  const flight = useRef<FlightRuntime>(createRuntime(preset, still))

  useEffect(() => {
    flight.current.targetAltitude = preset.startM
  }, [preset])

  return (
    <Atmosphere ref={atmosphereRef} date={SCENE_DATE} correctAltitude>
      <Rig
        preset={preset}
        cameraMode={cameraMode}
        atmosphereRef={atmosphereRef}
        balloonRef={balloonRef}
        flight={flight}
      />
      <group ref={balloonRef}>
        <Balloon flight={flight} />
      </group>
      <World />
      <StormFx flight={flight} />
      <EffectComposer multisampling={0} enableNormalPass>
        <Clouds
          qualityPreset={quality}
          coverage={preset.coverage}
          disableDefaultLayers
          localWeatherRepeat={preset.weatherRepeat}
          localWeatherVelocity={preset.weatherVelocity}
          localWeatherTexture='/clouds/local_weather.png'
          shapeTexture='/clouds/shape.bin'
          shapeDetailTexture='/clouds/shape_detail.bin'
          turbulenceTexture='/clouds/turbulence.png'
          stbnTexture='/clouds/stbn.bin'
        >
          {preset.layers.map((layer, index) => (
            <CloudLayer key={`${preset.id}-${index}`} {...layer} />
          ))}
        </Clouds>
        <AerialPerspective
          sky
          sunLight
          skyLight
          stbnTexture='/clouds/stbn.bin'
        />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <SMAA />
      </EffectComposer>
    </Atmosphere>
  )
}

interface RigProps {
  preset: CloudPreset
  cameraMode: CameraMode
  atmosphereRef: RefObject<AtmosphereApi | null>
  balloonRef: RefObject<Group | null>
  flight: RefObject<FlightRuntime>
}

function Rig({
  preset,
  cameraMode,
  atmosphereRef,
  balloonRef,
  flight
}: RigProps): null {
  const camera = useThree(state => state.camera)
  const keys = useRef(new Set<string>())
  const elapsed = useRef(0)
  const publishTimer = useRef(0)

  useEffect(() => {
    camera.up.set(0, 0, 1)
    camera.lookAt(0, 100, 5)
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code.startsWith('Arrow') ||
        event.code === 'KeyW' ||
        event.code === 'KeyS'
      ) {
        event.preventDefault()
      }
      keys.current.add(event.code)
    }
    const onKeyUp = (event: KeyboardEvent) => {
      keys.current.delete(event.code)
    }
    const onBlur = () => keys.current.clear()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [camera])

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05)
    elapsed.current += dt
    const f = flight.current
    const active = keys.current

    const up = active.has('ArrowUp') || active.has('KeyW')
    const down = active.has('ArrowDown') || active.has('KeyS')
    const left = active.has('ArrowLeft') || active.has('KeyA')
    const right = active.has('ArrowRight') || active.has('KeyD')
    const boost = active.has('ShiftLeft') || active.has('ShiftRight') ? 1.8 : 1

    const climb = (up ? 1 : 0) - (down ? 1 : 0)
    const turn = (right ? 1 : 0) - (left ? 1 : 0)

    if (climb !== 0) {
      f.targetAltitude = null
    }
    if (f.targetAltitude != null) {
      const diff = f.targetAltitude - f.altitude
      f.altitude += diff * Math.min(1, dt * 1.5)
      if (Math.abs(diff) < 2) {
        f.targetAltitude = null
      }
    } else if (!f.still) {
      f.altitude = Math.min(19_000, Math.max(30, f.altitude + climb * 17 * boost * dt))
    }

    if (!f.still) {
      f.heading += turn * 0.5 * dt
      f.bank = damp(f.bank, turn * 0.3, 3.5, dt)
      f.pitch = damp(f.pitch, climb * 0.035, 3, dt)
      f.speed = damp(f.speed, 32 * boost, 1.6, dt)
      f.east +=
        Math.sin(f.heading) * f.speed * dt + preset.windMps * 0.12 * dt
      f.north += Math.cos(f.heading) * f.speed * dt
    }

    const overlap =
      smoothstep(preset.baseM - 180, preset.baseM + 260, f.altitude) *
      (1 - smoothstep(preset.topM - 420, preset.topM + 160, f.altitude))
    f.inCloud = Math.min(1, overlap * (0.4 + preset.coverage * 0.6))
    f.storm = Math.min(1, f.inCloud * (0.4 + preset.hazard * 0.35))

    f.lightning = Math.max(0, f.lightning - dt * 2.4)
    if (f.storm > 0.5 && !f.still) {
      f.strikeTimer -= dt
      if (f.strikeTimer <= 0) {
        f.flashKey += 1
        f.lightning = 1
        f.strikeTimer = 1.9 + Math.random() * 3.4
      }
    } else {
      f.strikeTimer = Math.max(f.strikeTimer, 0.9)
    }

    const group = balloonRef.current
    if (group != null) {
      group.position.set(f.east, f.north, f.altitude)
      group.rotation.set(0, 0, f.heading)
    }

    const sin = Math.sin(f.heading)
    const cos = Math.cos(f.heading)

    if (cameraMode === 'basket') {
      camera.position.set(f.east, f.north, f.altitude + 1.68)
      cameraTarget.set(f.east + sin * 60, f.north + cos * 60, f.altitude + 3.4)
      camera.lookAt(cameraTarget)
      camera.rotation.z += f.bank * 0.4
    } else {
      const localX = -4.5
      const localY = -27
      camera.position.set(
        f.east + localX * cos - localY * sin,
        f.north + localX * sin + localY * cos,
        f.altitude + 8.5
      )
      cameraTarget.set(
        f.east + sin * 120,
        f.north + cos * 120,
        f.altitude + 12
      )
      camera.lookAt(cameraTarget)
      camera.rotation.z += f.bank * 0.22
    }

    const shake = f.storm * 0.22 + f.lightning * 0.9
    if (shake > 0.001) {
      const t = elapsed.current
      camera.position.x += Math.sin(t * 37.1) * shake * 0.55
      camera.position.y += Math.sin(t * 29.3 + 1.7) * shake * 0.45
      camera.position.z += Math.sin(t * 41.7 + 0.4) * shake * 0.3
      camera.rotation.z += Math.sin(t * 33.1) * shake * 0.012
    }

    const fov = cameraMode === 'basket' ? 74 : 62
    const perspective = camera as { fov: number; updateProjectionMatrix(): void }
    if (Math.abs(perspective.fov - fov) > 0.01) {
      perspective.fov = fov
      perspective.updateProjectionMatrix()
    }

    const atmosphere = atmosphereRef.current
    if (atmosphere != null) {
      atmosphere.worldToECEFMatrix.copy(ENU)
    }

    f.altitudeM = f.altitude
    f.altitudeFt = f.altitude * 3.28084
    f.headingDeg = ((f.heading * 180) / Math.PI) % 360
    f.windMps = preset.windMps + Math.sin(elapsed.current * 0.7) * 1.5
    f.fps = f.fps === 0 ? 1 / dt : f.fps * 0.92 + (1 / dt) * 0.08

    publishTimer.current += dt
    if (publishTimer.current >= 0.1) {
      publishTimer.current = 0
      const snapshot: FlightSnapshot = {
        altitudeM: f.altitudeM,
        altitudeFt: f.altitudeFt,
        speedMps: f.speed,
        headingDeg: f.headingDeg,
        inCloud: f.inCloud,
        storm: f.storm,
        windMps: f.windMps,
        fps: f.fps,
        flashKey: f.flashKey,
        lightning: f.lightning
      }
      flightStore.set(snapshot)
    }
  })

  return null
}
