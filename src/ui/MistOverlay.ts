// Depth quantisation: 1 / 200 = 0.005, matching the style-write cache granularity.
const DEPTH_STEPS = 200
const DEPTH_EPSILON_STEPS = 2

/** Full-screen vapour wash for flying inside a cloud. DOM opacity only: no draw calls, no filters. */
export class MistOverlay {
  private readonly root = document.createElement('div')
  private readonly wash = document.createElement('div')
  private readonly vignette = document.createElement('div')
  private lastStep = 0
  private live = false
  private storm = false

  constructor(container: HTMLElement) {
    this.root.className = 'mist-overlay'
    this.root.setAttribute('aria-hidden', 'true')
    this.wash.className = 'mist-wash'
    this.vignette.className = 'mist-vignette'
    this.root.append(this.wash, this.vignette)
    this.root.style.setProperty('--mist-ramp', '0')
    container.insertBefore(this.root, container.firstChild)
  }

  /** depth 0..1 penetration into a cloud; storm switches the palette. */
  set(depth: number, storm: boolean): void {
    // Negative and NaN depths collapse to 0; anything past 1 clamps.
    const clamped = depth > 0 ? Math.min(depth, 1) : 0
    const step = Math.round(clamped * DEPTH_STEPS)
    if (step !== this.lastStep) {
      this.lastStep = step
      const normalized = step / DEPTH_STEPS
      this.root.style.setProperty('--mist-ramp', (normalized * normalized).toFixed(4))
      const live = step >= DEPTH_EPSILON_STEPS
      if (live !== this.live) {
        this.live = live
        this.root.classList.toggle('is-live', live)
      }
    }
    if (storm !== this.storm) {
      this.storm = storm
      this.root.classList.toggle('storm', storm)
    }
  }

  reset(): void {
    this.set(0, false)
  }

  dispose(): void {
    this.root.remove()
  }
}
