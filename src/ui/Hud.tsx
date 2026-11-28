import type { HudProps } from '../types'

export function Hud({ preset, snapshot, quality }: HudProps) {
  return (
    <div className='hud'>
      <div className='hud-brand'>
        <span className='hud-brand-mark'>CLOUD STUDIES</span>
        <span className='hud-brand-sub'>a balloonist&rsquo;s field guide</span>
      </div>
      <div className='hud-readout'>
        {Math.round(snapshot.altitudeM).toLocaleString()} m ·{' '}
        {Math.round(snapshot.altitudeFt).toLocaleString()} ft · {preset.name} ·{' '}
        {quality} · {Math.round(snapshot.fps)} fps
      </div>
    </div>
  )
}
