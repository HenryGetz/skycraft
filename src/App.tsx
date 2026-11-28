import { Canvas } from '@react-three/fiber'
import { useEffect, useState, type ComponentProps } from 'react'

import { DEFAULT_PRESET_ID, getPreset, PRESETS } from './clouds/presets'
import { Hud } from './ui/Hud'
import { Scene } from './scene/Scene'
import { useFlightSnapshot } from './state/flightStore'
import type { CameraMode, CloudTypeId, Quality } from './types'

const params = new URLSearchParams(window.location.search)
const initialPresetId = getPreset(params.get('preset') ?? DEFAULT_PRESET_ID).id
const initialQuality = (
  ['low', 'medium', 'high', 'ultra'].includes(params.get('quality') ?? '')
    ? params.get('quality')
    : 'high'
) as Quality
const initialCamera: CameraMode =
  params.get('cam') === 'basket' ? 'basket' : 'chase'
const still = params.get('still') === '1'

function HudLayer(props: Omit<ComponentProps<typeof Hud>, 'snapshot'>) {
  const snapshot = useFlightSnapshot()
  return <Hud {...props} snapshot={snapshot} />
}

export default function App() {
  const [presetId, setPresetId] = useState<CloudTypeId>(initialPresetId)
  const [quality, setQuality] = useState<Quality>(initialQuality)
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialCamera)
  const preset = getPreset(presetId)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }
      if (event.code === 'KeyC') {
        setCameraMode(mode => (mode === 'chase' ? 'basket' : 'chase'))
        return
      }
      const index = Number.parseInt(event.key, 10)
      if (index >= 1 && index <= PRESETS.length) {
        setPresetId(PRESETS[index - 1].id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className='app'>
      <Canvas
        className='sky'
        camera={{ fov: 62, near: 0.3, far: 4e5 }}
        gl={{
          antialias: false,
          depth: false,
          toneMappingExposure: 10
        }}
      >
        <Scene
          preset={preset}
          quality={quality}
          cameraMode={cameraMode}
          still={still}
        />
      </Canvas>
      <HudLayer
        preset={preset}
        presets={PRESETS}
        quality={quality}
        cameraMode={cameraMode}
        onSelectPreset={setPresetId}
        onQualityChange={setQuality}
      />
    </div>
  )
}
