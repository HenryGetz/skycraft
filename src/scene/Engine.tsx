import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Vector3, type Group, type PerspectiveCamera } from 'three'

import { attachControls, readHeld, readPointer } from '../game/controls'
import { stepRunner } from '../game/runner'
import { CORRIDOR_HALF_WIDTH } from '../game/corridor'
import { run } from '../state/runStore'
import { Balloon } from './Balloon'

/** Fixed rig: the camera never rotates on its own and never changes its lens. */
const OFFSET = { back: 125, right: 12, up: 11 }
const LOOK = { ahead: 150, right: 3, up: 30 }
const FOV = 60

export function Engine() {
  const balloon = useRef<Group>(null)
  const flare = useRef(0)
  const camera = useThree(state => state.camera) as PerspectiveCamera
  const gl = useThree(state => state.gl)

  const scratch = useRef({
    position: new Vector3(),
    look: new Vector3()
  })

  useEffect(() => {
    camera.up.set(0, 0, 1)
    camera.fov = FOV
    camera.updateProjectionMatrix()
    return attachControls(gl.domElement, () => {
      flare.current = 1
    })
  }, [camera, gl])

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05)
    stepRunner(dt, readHeld(), readPointer())

    const x = run.lateral * CORRIDOR_HALF_WIDTH
    const altitude = run.altitude

    const group = balloon.current
    if (group != null) group.position.set(x, 0, altitude)

    const { position, look } = scratch.current
    position.set(x * 0.75 + OFFSET.right, -OFFSET.back, altitude + OFFSET.up)
    look.set(x * 0.75 + LOOK.right, LOOK.ahead, altitude + LOOK.up)
    camera.position.copy(position)
    camera.lookAt(look)
  })

  return (
    <group ref={balloon}>
      <Balloon flare={flare} />
    </group>
  )
}
