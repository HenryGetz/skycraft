import type { BiomeId, GraphicsTier } from '../types'

export interface PauseActions {
  onResume(): void
  onRestart(): void
  onTier(tier: GraphicsTier): void
  onMute(muted: boolean): void
  onPerf(visible: boolean): void
}

/** Pause sheet: tier switch, mute, perf badge, restart and biome badges. */
export class PauseModal {
  private readonly root = document.createElement('div')
  private readonly badges = document.createElement('div')
  private readonly tierButtons: Record<GraphicsTier, HTMLButtonElement>

  constructor(
    container: HTMLElement,
    private readonly actions: PauseActions,
    tier: GraphicsTier
  ) {
    this.root.className = 'pause'
    this.root.innerHTML = `
      <div class="pause-card">
        <div class="pause-title">Held aloft</div>
        <div class="pause-row">
          <span>Graphics</span>
          <div class="pause-tiers">
            <button data-tier="high" type="button">High</button>
            <button data-tier="medium" type="button">Medium</button>
          </div>
        </div>
        <div class="pause-row">
          <span>Sound</span>
          <button class="pause-mute" type="button">Mute</button>
        </div>
        <div class="pause-row">
          <span>Performance</span>
          <button class="pause-perf active" type="button">Badge on</button>
        </div>
        <div class="pause-badges"></div>
        <div class="pause-actions">
          <button class="pause-resume" type="button">Resume</button>
          <button class="pause-restart" type="button">Restart run</button>
        </div>
      </div>
    `
    container.appendChild(this.root)
    this.badges = this.root.querySelector('.pause-badges') as HTMLDivElement
    this.tierButtons = {
      high: this.root.querySelector('[data-tier="high"]') as HTMLButtonElement,
      medium: this.root.querySelector('[data-tier="medium"]') as HTMLButtonElement
    }
    this.setTier(tier)

    this.tierButtons.high.addEventListener('click', () => this.actions.onTier('high'))
    this.tierButtons.medium.addEventListener('click', () => this.actions.onTier('medium'))
    ;(this.root.querySelector('.pause-resume') as HTMLButtonElement).addEventListener('click', () => this.actions.onResume())
    ;(this.root.querySelector('.pause-restart') as HTMLButtonElement).addEventListener('click', () => this.actions.onRestart())
    const perf = this.root.querySelector('.pause-perf') as HTMLButtonElement
    perf.addEventListener('click', () => {
      const next = perf.dataset.on !== 'true'
      perf.dataset.on = String(next)
      perf.classList.toggle('active', !next)
      perf.textContent = next ? 'Badge off' : 'Badge on'
      this.actions.onPerf(next)
    })
    const mute = this.root.querySelector('.pause-mute') as HTMLButtonElement
    mute.addEventListener('click', () => {
      const next = mute.dataset.muted !== 'true'
      mute.dataset.muted = String(next)
      mute.textContent = next ? 'Unmute' : 'Mute'
      this.actions.onMute(next)
    })
  }

  setTier(tier: GraphicsTier): void {
    for (const [id, button] of Object.entries(this.tierButtons)) {
      button.classList.toggle('active', id === tier)
    }
  }

  setBiomes(unlocked: BiomeId[]): void {
    this.badges.innerHTML = unlocked
      .map(id => `<span class="pause-badge">${id.replace('stormspires', 'storm spires')}</span>`)
      .join('')
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('pause-open', visible)
  }

  get visible(): boolean {
    return this.root.classList.contains('pause-open')
  }
}
