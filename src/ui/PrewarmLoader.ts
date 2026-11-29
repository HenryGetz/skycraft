/** Startup veil: terrain chunks and shaders warm behind this until flight. */
export class PrewarmLoader {
  private readonly root = document.createElement('div')
  private readonly bar = document.createElement('div')
  private readonly label = document.createElement('div')

  constructor(container: HTMLElement) {
    this.root.className = 'prewarm'
    this.root.innerHTML = `
      <div class="prewarm-title">Skycraft</div>
      <div class="prewarm-track"><div class="prewarm-bar"></div></div>
      <div class="prewarm-label">summoning the wind</div>
    `
    this.bar = this.root.querySelector('.prewarm-bar') as HTMLDivElement
    this.label = this.root.querySelector('.prewarm-label') as HTMLDivElement
    container.appendChild(this.root)
  }

  progress(value: number, label?: string): void {
    this.bar.style.transform = `scaleX(${Math.min(1, Math.max(0, value))})`
    if (label != null) this.label.textContent = label
  }

  async done(): Promise<void> {
    this.root.classList.add('prewarm-done')
    await new Promise<void>(resolve => {
      setTimeout(resolve, 650)
    })
    this.root.remove()
  }

  fail(message: string): void {
    this.label.textContent = message
    this.root.classList.add('prewarm-error')
  }
}
