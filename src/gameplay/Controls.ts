import type { GraphicsTier } from '../types'

export interface ControlsState {
  /** Accumulated horizontal drag, -1 .. 1 across the corridor. */
  x: number
  /** Vertical gesture: -1 vent (down) .. 1 burner (up). */
  y: number
  dragging: boolean
  held: { left: boolean; right: boolean; up: boolean; down: boolean }
}

/**
 * Touch/pointer flight input.
 *
 * Horizontal: the drag is integrated from where the thumb went down, and a
 * drag of `corridorDrag` of the viewport crosses the whole corridor, so a 5%
 * swipe only nudges the balloon. Vertical: dragging up fires the burner,
 * dragging down vents; releasing re-centres the gesture (the envelope keeps
 * its heat and holds altitude).
 */
export class Controls {
  readonly state: ControlsState = {
    x: 0,
    y: 0,
    dragging: false,
    held: { left: false, right: false, up: false, down: false }
  }

  private pointerId = -1
  private originX = 0
  private originY = 0
  private width = 1
  private height = 1
  private anchorX = 0

  /** Fraction of viewport width for a full corridor traversal. */
  private readonly corridorDrag = 0.55
  /** Fraction of viewport height for full burner / full vent. */
  private readonly verticalDrag = 0.2

  private readonly detach: Array<() => void> = []

  constructor(
    private readonly element: HTMLElement,
    private readonly onStart: () => void,
    private readonly tier: GraphicsTier
  ) {
    void this.tier
    this.bind()
  }

  reset(): void {
    this.state.x = 0
    this.state.y = 0
    this.state.dragging = false
    this.anchorX = 0
  }

  dispose(): void {
    for (const detach of this.detach) detach()
    this.detach.length = 0
  }

  private bind(): void {
    const element = this.element
    const down = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      this.pointerId = event.pointerId
      this.width = element.clientWidth || 1
      this.height = element.clientHeight || 1
      this.originX = event.clientX
      this.originY = event.clientY
      this.anchorX = this.state.x
      this.state.dragging = true
      this.state.y = 0
      element.setPointerCapture(event.pointerId)
      this.onStart()
    }
    const move = (event: PointerEvent): void => {
      if (event.pointerId !== this.pointerId) return
      const dx = (event.clientX - this.originX) / (this.width * this.corridorDrag)
      const dy = -(event.clientY - this.originY) / (this.height * this.verticalDrag)
      if (Math.abs(dx) > 0.004) {
        this.state.x = clamp(this.anchorX + dx, -1, 1)
      }
      this.state.y = clamp(dy, -1, 1)
    }
    const up = (event: PointerEvent): void => {
      if (event.pointerId !== this.pointerId) return
      this.pointerId = -1
      this.state.dragging = false
      this.state.y = 0
      // Lateral trim holds where the thumb left it.
      this.anchorX = this.state.x
    }

    element.addEventListener('pointerdown', down)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', up)
    element.addEventListener('pointerleave', up)
    // Keyboard parity: WASD and arrows drive the same axes.
    const key = (event: KeyboardEvent): void => this.setKey(event, event.type === 'keydown')
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)

    this.detach.push(
      () => element.removeEventListener('pointerdown', down),
      () => element.removeEventListener('pointermove', move),
      () => element.removeEventListener('pointerup', up),
      () => element.removeEventListener('pointercancel', up),
      () => element.removeEventListener('pointerleave', up),
      () => window.removeEventListener('keydown', key),
      () => window.removeEventListener('keyup', key)
    )
  }

  private setKey(event: KeyboardEvent, pressed: boolean): void {
    const held = this.state.held
    switch (event.code) {
      case 'KeyA':
      case 'ArrowLeft':
        held.left = pressed
        break
      case 'KeyD':
      case 'ArrowRight':
        held.right = pressed
        break
      case 'KeyW':
      case 'ArrowUp':
        held.up = pressed
        break
      case 'KeyS':
      case 'ArrowDown':
        held.down = pressed
        break
      default:
        return
    }
    event.preventDefault()
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
