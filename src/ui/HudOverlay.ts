const ALTITUDE_FLOOR = 40
const ALTITUDE_SPAN = 1080

type WindBand = { from: number; to: number; label: 'high' | 'mid' | 'low'; tailwind: number }

/** Rail position for an altitude, in permille of the rail height; shared by dot, label and bands. */
function altitudePermille(metres: number): number {
  const normalized = Math.min(1, Math.max(0, (metres - ALTITUDE_FLOOR) / ALTITUDE_SPAN))
  return Math.round(normalized * 1000)
}

/** Minimal in-run HUD: distance, best, altitude rail with wind bands, pause, hints, toasts. */
export class HudOverlay {
  private readonly root = document.createElement('div')
  private readonly distanceValue = document.createElement('span')
  private readonly bestValue = document.createElement('span')
  private lastDistance = -1
  private lastBest = -1
  private readonly dot = document.createElement('div')
  private readonly altitudeLabel = document.createElement('span')
  private readonly multiplier: HTMLSpanElement
  private readonly windBandsHost: HTMLDivElement = document.createElement('div')
  private readonly hint = document.createElement('div')
  private readonly toast = document.createElement('div')
  readonly pauseButton = document.createElement('button')

  private lastAltitude: number | null = null
  private lastAltitudePermille = -1
  private lastMultiplier = 1
  private lastWindSignature = ''

  private toastTimer = 0
  private hintTimer = 0

  constructor(container: HTMLElement) {
    this.root.className = 'hud'
    this.root.innerHTML = `
      <div class="hud-score">
        <div class="hud-distance"><span class="hud-value">0</span><span class="hud-unit">m</span><span class="hud-multiplier" hidden></span></div>
        <div class="hud-best">best <span class="hud-best-value">0</span> m</div>
      </div>
      <div class="hud-rail">
        <span class="hud-rail-tick" style="bottom: 16.7%">low</span>
        <span class="hud-rail-tick" style="bottom: 50%">mid</span>
        <span class="hud-rail-tick" style="bottom: 83.3%">high</span>
      </div>
      <div class="hud-hint">drag to steer \u00b7 up to burn \u00b7 down to vent</div>
      <div class="hud-toast"></div>
    `
    this.windBandsHost.className = 'hud-rail-bands'
    this.windBandsHost.setAttribute('role', 'img')
    this.windBandsHost.setAttribute('aria-label', 'No wind shear bands')
    const rail = this.root.querySelector('.hud-rail')
    rail?.prepend(this.windBandsHost)
    rail?.appendChild(this.altitudeLabel)
    rail?.appendChild(this.dot)
    this.dot.className = 'hud-rail-dot'
    this.altitudeLabel.className = 'hud-rail-label'
    this.altitudeLabel.textContent = '0 m'
    this.pauseButton.className = 'hud-pause'
    this.pauseButton.type = 'button'
    this.pauseButton.setAttribute('aria-label', 'Pause')
    this.pauseButton.innerHTML = '<span></span><span></span>'
    this.root.appendChild(this.pauseButton)
    container.appendChild(this.root)

    this.distanceValue = this.root.querySelector('.hud-value') as HTMLSpanElement
    this.bestValue = this.root.querySelector('.hud-best-value') as HTMLSpanElement
    this.multiplier = this.root.querySelector('.hud-multiplier') as HTMLSpanElement
    this.hint = this.root.querySelector('.hud-hint') as HTMLDivElement
    this.toast = this.root.querySelector('.hud-toast') as HTMLDivElement
    this.hintTimer = 7

  }

  update(distance: number, best: number, altitude: number, dt: number): void {
    const metres = Math.round(distance)
    if (metres !== this.lastDistance) {
      this.lastDistance = metres
      this.distanceValue.textContent = String(metres)
    }
    const bestMetres = Math.round(best)
    if (bestMetres !== this.lastBest) {
      this.lastBest = bestMetres
      this.bestValue.textContent = String(bestMetres)
    }
    this.setAltitude(altitude)

    if (this.hintTimer > 0) {
      this.hintTimer -= dt
      const alpha = Math.min(1, this.hintTimer / 1.6)
      this.hint.style.opacity = String(alpha)
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt
      this.toast.style.opacity = String(Math.min(1, this.toastTimer))
    }
  }

  /** Places the rail dot and its metre label; skips DOM writes unless a value actually changes. */
  setAltitude(metres: number): void {
    const rounded = Math.round(metres)
    if (rounded !== this.lastAltitude) {
      this.lastAltitude = rounded
      this.altitudeLabel.textContent = `${rounded} m`
    }
    const permille = altitudePermille(metres)
    if (permille !== this.lastAltitudePermille) {
      this.lastAltitudePermille = permille
      const percent = `${permille / 10}%`
      this.dot.style.bottom = percent
      this.altitudeLabel.style.bottom = percent
    }
  }

  /** Tints the altitude rail behind the dot; bands marked `high` also get a chevron. */
  setWindBands(bands: readonly WindBand[]): void {
    const signature = bands.map(band => `${band.from}:${band.to}:${band.label}:${band.tailwind}`).join('|')
    if (signature === this.lastWindSignature) return
    this.lastWindSignature = signature
    this.windBandsHost.replaceChildren()
    const described: string[] = []
    for (const band of bands) {
      const low = Math.min(band.from, band.to)
      const high = Math.max(band.from, band.to)
      const start = altitudePermille(low)
      const end = altitudePermille(high)
      if (end <= start) continue
      const node = document.createElement('span')
      node.className = `hud-rail-band hud-rail-band-${band.label}`
      node.style.bottom = `${start / 10}%`
      node.style.height = `${(end - start) / 10}%`
      this.windBandsHost.appendChild(node)
      described.push(`${band.label} ${Math.round(low)}\u2013${Math.round(high)} m, tailwind ${band.tailwind}`)
    }
    const label = described.length > 0 ? `Wind shear ${described.join('; ')}` : 'No wind shear bands'
    this.windBandsHost.setAttribute('aria-label', label)
  }

  /** Compact `2x` badge after the distance; pulses whenever the factor climbs, hidden at 1x. */
  setMultiplier(value: number): void {
    const factor = Number.isFinite(value) ? Math.max(1, Math.round(value)) : 1
    if (factor === this.lastMultiplier) return
    const rose = factor > this.lastMultiplier
    this.lastMultiplier = factor
    if (factor <= 1) {
      this.multiplier.hidden = true
      this.multiplier.classList.remove('is-pulsing')
      return
    }
    this.multiplier.textContent = `${factor}x`
    this.multiplier.hidden = false
    if (!rose) return
    this.multiplier.classList.remove('is-pulsing')
    void this.multiplier.offsetWidth
    this.multiplier.classList.add('is-pulsing')
  }



  showToast(text: string, seconds = 4.5): void {
    this.toast.textContent = text
    this.toast.style.opacity = '1'
    this.toastTimer = seconds
  }

  setPaused(paused: boolean): void {
    this.root.classList.toggle('hud-paused', paused)
  }

  dispose(): void {
    this.root.remove()
  }
}
