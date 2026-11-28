import { Canvas } from '@react-three/fiber'

import { Scene } from './scene/Scene'
import { Hud } from './ui/Hud'

export default function App() {
  return (
    <div className='app'>
      <Canvas
        className='sky'
        dpr={[1, 1.5]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMappingExposure: 1
        }}
        camera={{ fov: 60, near: 1, far: 90000, position: [9, -80, 627] }}
      >
        <Scene />
      </Canvas>
      <Hud />
    </div>
  )
}
