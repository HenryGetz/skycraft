import { CloudField, CloudSea } from './CloudField'
import { Engine } from './Engine'
import { SkyDome, SUN_DIRECTION } from './SkyDome'
import { Terrain } from './Terrain'

const SUN_POSITION = SUN_DIRECTION.clone().multiplyScalar(3200)

export function Scene() {
  return (
    <>
      <hemisphereLight args={['#dceaff', '#4c4a3c', 1.05]} />
      <ambientLight intensity={0.38} color='#cfe0ff' />
      <directionalLight
        position={SUN_POSITION}
        intensity={2.5}
        color='#fff2dd'
      />
      <SkyDome />
      <Terrain />
      <CloudSea />
      <CloudField />
      <Engine />
    </>
  )
}
