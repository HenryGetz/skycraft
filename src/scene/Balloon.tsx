import { useFrame } from '@react-three/fiber'
import { useRef, type RefObject } from 'react'
import { Group } from 'three'

import type { FlightRuntime } from '../types'

export interface BalloonProps {
  flight: RefObject<FlightRuntime>
}

export function Balloon({ flight }: BalloonProps) {
  const envelope = useRef<Group>(null)

  useFrame(() => {
    const f = flight.current
    if (f == null || envelope.current == null) {
      return
    }
    envelope.current.rotation.y = f.bank
    envelope.current.rotation.x = f.pitch
  })

  return (
    <group>
      <mesh position={[0, 0, 1]}>
        <boxGeometry args={[2.2, 2, 2.4]} />
        <meshBasicMaterial color='#8a5a2b' />
      </mesh>
      <group ref={envelope}>
        <mesh position={[0, 0, 12]}>
          <sphereGeometry args={[6, 24, 16]} />
          <meshBasicMaterial color='#c94f3d' />
        </mesh>
      </group>
    </group>
  )
}
