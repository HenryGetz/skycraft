import { CloudsSky } from './CloudsSky'
import { Engine } from './Engine'
import { SunLight } from './SunLight'
import { Terrain } from './Terrain'

export function Scene() {
  return (
    <>
      <CloudsSky />
      <SunLight />
      <Terrain />
      <Engine />
    </>
  )
}
