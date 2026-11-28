import { Canvas } from '@react-three/fiber'

import { Scene } from './scene/Scene'
import { Hud } from './ui/Hud'

export default function App() {
  return (
    <div className='app'>
      <Canvas
        className='sky'
        dpr={[1, 2]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMappingExposure: 1
        }}
        camera={{ fov: 60, near: 0.4, far: 42000, position: [0, -26, 8] }}
      >
        <Scene />
      </Canvas>
      <Hud />
    </div>
  )
}
