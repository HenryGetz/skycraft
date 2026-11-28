export type Intent = 'up' | 'down' | 'left' | 'right'

export interface Held {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
}

export interface PointerState {
  /** Normalised drag, -1 .. 1 on each axis, relative to the drag origin. */
  x: number
  y: number
  active: boolean
}

const held: Held = { up: false, down: false, left: false, right: false }

const pointerState: PointerState = { x: 0, y: 0, active: false }

export function readHeld(): Held {
  return held
}

export function readPointer(): PointerState {
  return pointerState
}

const KEY_MAP: Record<string, keyof Held> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right'
}

/** Fraction of the viewport a full-range drag covers. */
const DRAG_RATIO_X = 0.34
const DRAG_RATIO_Y = 0.3

export function attachControls(
  element: HTMLElement,
  onStart: () => void
): () => void {
  let pointerId = -1
  let originX = 0
  let originY = 0
  let width = 1
  let height = 1

  const down = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = event.target as Element | null
    if (target != null && target.closest('[data-ui]') != null) return
    pointerId = event.pointerId
    originX = event.clientX
    originY = event.clientY
    width = element.clientWidth || 1
    height = element.clientHeight || 1
    width = element.clientWidth || 1
    height = element.clientHeight || 1
    pointerState.active = true
    pointerState.y = 0
    onStart()
  }

  const move = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return
    const nx = pointerState.x + (event.clientX - originX) / (width * DRAG_RATIO_X)
    const ny = (event.clientY - originY) / (height * DRAG_RATIO_Y)
    pointerState.x = Math.max(-1, Math.min(1, nx))
    pointerState.y = Math.max(-1, Math.min(1, ny))
  }

  const up = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return
    pointerId = -1
    pointerState.active = false
    // Releasing the thumb stops climbing instantly; the lateral trim holds.
    pointerState.y = 0
  }

  const keyDown = (event: KeyboardEvent): void => {
    const key = KEY_MAP[event.code]
    if (key == null) return
    if (key === 'up' || key === 'down') event.preventDefault()
    held[key] = true
  }

  const keyUp = (event: KeyboardEvent): void => {
    const key = KEY_MAP[event.code]
    if (key == null) return
    held[key] = false
  }

  const blur = (): void => {
    held.up = false
    held.down = false
    held.left = false
    held.right = false
    pointerState.active = false
  }

  element.addEventListener('pointerdown', down)
  element.addEventListener('pointermove', move)
  element.addEventListener('pointerup', up)
  element.addEventListener('pointercancel', up)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', blur)

  return () => {
    element.removeEventListener('pointerdown', down)
    element.removeEventListener('pointermove', move)
    element.removeEventListener('pointerup', up)
    element.removeEventListener('pointercancel', up)
    window.removeEventListener('keydown', keyDown)
    window.removeEventListener('keyup', keyUp)
    window.removeEventListener('blur', blur)
    blur()
  }
}
