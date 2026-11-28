import { useMemo } from 'react'
import { Vector3 } from 'three'

export const SUN_DIRECTION = new Vector3(-0.5, -0.36, 0.79).normalize()

export function SunLight() {
  const position = useMemo(() => SUN_DIRECTION.clone().multiplyScalar(4000), [])
  return (
    <>
      <hemisphereLight args={['#eaf3ff', '#5a5847', 2.4]} />
      <ambientLight intensity={0.75} color='#dbe9ff' />
      <directionalLight position={position} intensity={3.6} color='#fff3e0' />
    </>
  )
}
