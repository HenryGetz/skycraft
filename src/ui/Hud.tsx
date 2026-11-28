import { useEffect } from 'react'

import {
  setPaused,
  setQuality,
  startRun,
  toggleMuted,
  useRun
} from '../state/runStore'

import { ALT_MAX, ALT_MIN } from '../game/corridor'

function formatDistance(value: number): string {
  return Math.round(value).toLocaleString('en-US')
}

function altitudePercent(altitude: number): number {
  const clamped = Math.min(ALT_MAX, Math.max(ALT_MIN, altitude))
  return ((clamped - ALT_MIN) / (ALT_MAX - ALT_MIN)) * 100
}

function PauseIcon(): React.JSX.Element {
  return (
    <svg viewBox='0 0 24 24' width='16' height='16' aria-hidden='true'>
      <rect x='6' y='5' width='4' height='14' rx='1.4' fill='currentColor' />
      <rect x='14' y='5' width='4' height='14' rx='1.4' fill='currentColor' />
    </svg>
  )
}

function Hint({ visible }: { visible: boolean }): React.JSX.Element {
  return (
    <div className={`hud-hint ${visible ? 'show' : ''}`}>
      <span className='hud-hint-dot' />
      drag anywhere · the balloon follows your thumb
    </div>
  )
}

export function Hud() {
  const run = useRun()

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code === 'Escape') {
        setPaused(!run.paused)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [run.phase, run.paused])

  const showHud = !run.paused

  return (
    <div className='hud'>
      {showHud && (
        <>
          <div className='hud-distance'>
            <div className='hud-distance-value'>
              {formatDistance(run.distance)}
              <span className='hud-unit'>m</span>
            </div>
            <div className='hud-distance-best'>best {formatDistance(run.best)} m</div>
          </div>

          <button
            className='hud-pause'
            data-ui
            aria-label='Pause'
            onClick={() => setPaused(true)}
          >
            <PauseIcon />
          </button>

          <div className='hud-rail' aria-hidden='true'>
            <div className='hud-rail-ticks'>
              <span />
              <span />
            </div>
            <div
              className='hud-rail-dot'
              style={{ bottom: `${altitudePercent(run.altitude)}%` }}
            />
          </div>

          {run.hazard != null && <div className='hud-hazard'>{run.hazard}</div>}
          <Hint visible={run.distance < 160} />
        </>
      )}

      {run.paused && (
        <div className='hud-modal-wrap' data-ui>
          <div className='hud-modal'>
            <h2>Paused</h2>
            <button className='hud-button primary' onClick={() => setPaused(false)}>
              Resume
            </button>
            <div className='hud-quality' role='group' aria-label='Quality'>
              {(['low', 'mid', 'high'] as const).map(quality => (
                <button
                  key={quality}
                  className={`hud-chip ${run.quality === quality ? 'active' : ''}`}
                  onClick={() => setQuality(quality)}
                >
                  {quality}
                </button>
              ))}
            </div>
            <div className='hud-row'>
              <button className='hud-button' onClick={toggleMuted}>
                {run.muted ? 'Unmute' : 'Mute'}
              </button>
              <button className='hud-button' onClick={startRun}>
                Restart run
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
