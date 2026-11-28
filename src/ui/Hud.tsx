import { useEffect } from 'react'

import {
  setPaused,
  setQuality,
  startRun,
  toggleMuted,
  useRun
} from '../state/runStore'

const ALT_MIN = 260
const ALT_MAX = 2600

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

function Onboarding(): React.JSX.Element {
  return (
    <div className='hud-onboarding'>
      <h1>Skycraft</h1>
      <p>Swipe to steer. Dodge the storms.</p>
      <div className='hud-ghost' aria-hidden='true'>
        <span className='ghost up'>↑</span>
        <span className='ghost left'>←</span>
        <span className='ghost down'>↓</span>
        <span className='ghost right'>→</span>
      </div>
    </div>
  )
}

export function Hud() {
  const run = useRun()

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.code === 'Escape' && run.phase !== 'crashed') {
        setPaused(!run.paused)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [run.phase, run.paused])

  const showHud = run.phase !== 'crashed' && !run.paused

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
          {run.phase === 'ready' && <Onboarding />}
        </>
      )}

      {run.paused && run.phase !== 'crashed' && (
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

      {run.phase === 'crashed' && (
        <div className='hud-modal-wrap' data-ui>
          <div className='hud-modal'>
            <h2>Run ended</h2>
            <div className='hud-score'>{formatDistance(run.distance)} m</div>
            <p className='hud-muted'>
              {run.crash?.reason ?? 'Lost to the weather.'} · best{' '}
              {formatDistance(run.best)} m
            </p>
            <button className='hud-button primary large' onClick={startRun}>
              Fly again
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
