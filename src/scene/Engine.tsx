import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Vector3, type Group, type PerspectiveCamera } from 'three'

import { attachControls, readHeld, type Intent } from '../game/controls'
import { stepRunner } from '../game/runner'
import { CORRIDOR_HALF_WIDTH } from '../game/corridor'
import { run } from '../state/runStore'
import { Balloon } from './Balloon'

const CAMERA_OFFSET = { back: 80, right: 9, up: 7 }
const LOOK_AHEAD = 86

export function Engine() {
  const balloon = useRef<Group>(null)
  const flare = useRef(0)
  const intents = useRef<Intent[]>([])
  const camera = useThree(state => state.camera) as PerspectiveCamera
  const gl = useThree(state => state.gl)

  const scratch = useRef({
    position: new Vector3(),
    look: new Vector3()
  })

  useEffect(() => {
    const detach = attachControls(gl.domElement, intent => {
      intents.current.push(intent)
      if (intent === 'up') flare.current = 1
    })
    return detach
  }, [gl])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)
    stepRunner(dt, readHeld(), intents.current)
    intents.current.length = 0

    const x = run.lateral * CORRIDOR_HALF_WIDTH
    const altitude = run.altitude
    const group = balloon.current
    if (group != null) {
      group.position.set(x, 0, altitude)
      group.rotation.z = -run.lateral * 0.06
      group.rotation.x = 0
    }

    const { position, look } = scratch.current
    const t = state.clock.elapsedTime
    position.set(
      x * 0.32 + CAMERA_OFFSET.right + Math.sin(t * 0.4) * 0.4,
      -CAMERA_OFFSET.back,
      altitude + CAMERA_OFFSET.up
    )
    look.set(x * 0.38 + 2, LOOK_AHEAD, altitude + 2)

    const ease = 1 - Math.exp(-4.5 * dt)
    camera.position.lerp(position, ease)
    camera.lookAt(look)
    camera.rotation.z += run.lateral * 0.045

    const targetFov = 58 + Math.min(8, (run.speed - 32) * 0.22)
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-2.2 * dt))
      camera.updateProjectionMatrix()
    }
  })

  return (
    <group ref={balloon}>
      <Balloon flare={flare} />
    </group>
  )
}
