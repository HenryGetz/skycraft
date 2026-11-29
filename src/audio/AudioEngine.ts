/**
 * Procedural flight audio: filtered noise for the wind, a low roar for the
 * burner, and a soft thud for envelope impacts. No samples, no assets; the
 * context starts on the first gesture to satisfy autoplay policy.
 */
export class AudioEngine {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private windGain: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private burnerGain: GainNode | null = null
  private burnerFilter: BiquadFilterNode | null = null
  private muted = false
  private started = false

  constructor() {
    const resume = (): void => {
      this.ensure()
      window.removeEventListener('pointerdown', resume)
      window.removeEventListener('keydown', resume)
    }
    window.addEventListener('pointerdown', resume, { passive: true })
    window.addEventListener('keydown', resume)
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.master != null && this.context != null) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.context.currentTime, 0.15)
    }
  }

  /** Speed drives the wind bed; burner state opens the roar. */
  update(speed: number, burner: number, altitude: number): void {
    const context = this.context
    if (context == null) return
    const now = context.currentTime
    const wind = Math.min(1, Math.max(0, (speed - 20) / 90))
    this.windGain?.gain.setTargetAtTime(0.05 + wind * 0.34, now, 0.25)
    this.windFilter?.frequency.setTargetAtTime(260 + wind * 1150 + altitude * 0.12, now, 0.4)
    this.burnerGain?.gain.setTargetAtTime(burner * 0.24, now, 0.08)
    this.burnerFilter?.frequency.setTargetAtTime(420 + burner * 520, now, 0.1)
  }

  /** Impact thump: a short pitch-dropping sine burst. */
  thud(strength = 1): void {
    const context = this.context
    if (context == null || this.master == null) return
    const now = context.currentTime
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(120, now)
    oscillator.frequency.exponentialRampToValueAtTime(42, now + 0.28)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.5 * strength, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4)
    oscillator.connect(gain).connect(this.master)
    oscillator.start(now)
    oscillator.stop(now + 0.45)
  }

  private ensure(): void {
    if (this.started) {
      void this.context?.resume()
      return
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (Ctor == null) return
    const context = new Ctor()
    const master = context.createGain()
    master.gain.value = this.muted ? 0 : 0.5
    master.connect(context.destination)

    const length = Math.floor(context.sampleRate * 2)
    const buffer = context.createBuffer(1, length, context.sampleRate)
    const data = buffer.getChannelData(0)
    let last = 0
    for (let index = 0; index < length; index += 1) {
      // Pink-ish noise: one-pole low-passed white noise reads as moving air.
      last = last * 0.94 + (Math.random() * 2 - 1) * 0.06
      data[index] = last * 3.2
    }

    const windSource = context.createBufferSource()
    windSource.buffer = buffer
    windSource.loop = true
    const windFilter = context.createBiquadFilter()
    windFilter.type = 'bandpass'
    windFilter.Q.value = 0.7
    const windGain = context.createGain()
    windGain.gain.value = 0
    windSource.connect(windFilter).connect(windGain).connect(master)
    windSource.start()

    const burnerSource = context.createBufferSource()
    burnerSource.buffer = buffer
    burnerSource.loop = true
    burnerSource.playbackRate.value = 0.7
    const burnerFilter = context.createBiquadFilter()
    burnerFilter.type = 'lowpass'
    burnerFilter.Q.value = 1.6
    const burnerGain = context.createGain()
    burnerGain.gain.value = 0
    burnerSource.connect(burnerFilter).connect(burnerGain).connect(master)
    burnerSource.start()

    this.context = context
    this.master = master
    this.windGain = windGain
    this.windFilter = windFilter
    this.burnerGain = burnerGain
    this.burnerFilter = burnerFilter
    this.started = true
    void context.resume()
  }
}
