import { useFrame } from '@react-three/fiber'
import { useRef, type RefObject } from 'react'
import {
  Mesh,
  PointLight,
  Vector2,
  type Group
} from 'three'

/** Envelope profile in metres: radius (x) against height (y), neck at the base. */
const ENVELOPE = [
  [0, 10.4],
  [1.5, 10.05],
  [3.5, 9.4],
  [5.3, 8.2],
  [6.4, 6.5],
  [6.9, 4.4],
  [6.8, 2.2],
  [6.1, 0.2],
  [4.8, -1.6],
  [3.1, -3.1],
  [1.9, -4.1],
  [1.35, -4.7],
  [0.7, -5.0],
  [0, -5.1]
].map(([x, y]) => new Vector2(x, y))

const NECK = -4.6
const BASKET_TOP = -5.0
const BASKET_BOTTOM = -6.6

export function Balloon({
  flare
}: {
  flare: RefObject<number>
}): React.JSX.Element {
  const flame = useRef<Mesh>(null)
  const light = useRef<PointLight>(null)
  const group = useRef<Group>(null)

  useFrame((state, delta) => {
    flare.current = Math.max(0, flare.current - delta * 1.8)
    const value = flare.current
    const scale = 0.4 + value * 1.7 + Math.sin(state.clock.elapsedTime * 22) * 0.08 * value
    if (flame.current != null) {
      flame.current.scale.set(scale, 0.6 + value * 2.0, scale)
      flame.current.visible = value > 0.02
    }
    if (light.current != null) light.current.intensity = 8 + value * 110
    if (group.current != null) {
      group.current.rotation.z = Math.sin(state.clock.elapsedTime * 0.9) * 0.025
      group.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.63) * 0.018
    }
  })

  return (
    <group ref={group}>
      <group rotation={[-Math.PI / 2, 0, 0]}>
      <mesh>
        <latheGeometry args={[ENVELOPE, 44]} />
        <meshStandardMaterial
          color='#d1503a'
          emissive='#48170e'
          emissiveIntensity={0.4}
          side={2}
          roughness={0.92}
          metalness={0.02}
        />
      </mesh>

      <mesh>
        <latheGeometry args={[ENVELOPE, 44, Math.PI * 0.18, Math.PI * 0.2]} />
        <meshStandardMaterial color='#f4e8d2' side={2} roughness={0.9} />
      </mesh>

      {[0.62, 0.72, 0.82].map(offset => (
        <mesh key={offset}>
          <latheGeometry args={[ENVELOPE, 3, Math.PI * offset, 0.05]} />
          <meshStandardMaterial color='#28455c' side={2} roughness={0.8} />
        </mesh>
      ))}
      </group>

      {[0, 1, 2, 3].map(index => {
        const angle = (index / 4) * Math.PI * 2 + Math.PI / 4
        return (
          <mesh
            key={`rope-${index}`}
            position={[Math.cos(angle) * 1.15, Math.sin(angle) * 1.15, (NECK + BASKET_TOP) / 2]}
          >
            <cylinderGeometry args={[0.035, 0.035, 0.9, 5]} />
            <meshStandardMaterial color='#d9c7a3' roughness={0.9} />
          </mesh>
        )
      })}

      <mesh position={[0, 0, (BASKET_TOP + BASKET_BOTTOM) / 2]}>
        <cylinderGeometry args={[1.05, 0.88, 1.7, 10, 1, true]} />
        <meshStandardMaterial color='#8a6535' side={2} roughness={0.85} />
      </mesh>
      <mesh position={[0, 0, BASKET_BOTTOM - 0.05]}>
        <cylinderGeometry args={[0.88, 0.88, 0.12, 10]} />
        <meshStandardMaterial color='#5f4423' roughness={0.85} />
      </mesh>
      <mesh position={[0, 0, BASKET_TOP + 0.06]}>
        <torusGeometry args={[1.05, 0.075, 6, 12]} />
        <meshStandardMaterial color='#a87f45' roughness={0.8} />
      </mesh>

      <mesh ref={flame} position={[0, 0, NECK - 0.35]}>
        <coneGeometry args={[0.42, 2.0, 8]} />
        <meshBasicMaterial color='#ffc27a' transparent opacity={0.92} />
      </mesh>
      <pointLight
        ref={light}
        position={[0, 0, NECK - 0.2]}
        color='#ff9d4f'
        intensity={10}
        distance={22}
        decay={2}
      />
    </group>
  )
}
