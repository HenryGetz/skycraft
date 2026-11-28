export type Intent = 'up' | 'down' | 'left' | 'right'

export interface Held {
  up: boolean
  down: boolean
  left: boolean
  right: boolean
}

const held: Held = { up: false, down: false, left: false, right: false }

export function readHeld(): Held {
  return held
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

export function attachControls(
  element: HTMLElement,
  onSwipe: (intent: Intent) => void
): () => void {
  let active = false
  let startX = 0
  let startY = 0
  let startAt = 0
  let pointerId = -1

  const down = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const target = event.target as Element | null
    if (target != null && target.closest('[data-ui]') != null) return
    active = true
    pointerId = event.pointerId
    startX = event.clientX
    startY = event.clientY
    startAt = performance.now()
  }

  const up = (event: PointerEvent): void => {
    if (!active || event.pointerId !== pointerId) return
    active = false
    const dx = event.clientX - startX
    const dy = event.clientY - startY
    if (performance.now() - startAt > 700) return
    const ax = Math.abs(dx)
    const ay = Math.abs(dy)
    if (Math.max(ax, ay) < 24) {
      onSwipe('up')
      return
    }
    onSwipe(ax > ay ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
  }

  const cancel = (): void => {
    active = false
  }

  const keyDown = (event: KeyboardEvent): void => {
    const mapped = KEY_MAP[event.code]
    if (mapped == null) return
    event.preventDefault()
    held[mapped] = true
  }

  const keyUp = (event: KeyboardEvent): void => {
    const mapped = KEY_MAP[event.code]
    if (mapped != null) held[mapped] = false
  }

  const blur = (): void => {
    held.up = false
    held.down = false
    held.left = false
    held.right = false
  }

  element.addEventListener('pointerdown', down)
  element.addEventListener('pointerup', up)
  element.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', keyDown)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', blur)

  return () => {
    element.removeEventListener('pointerdown', down)
    element.removeEventListener('pointerup', up)
    element.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', keyDown)
    window.removeEventListener('keyup', keyUp)
    window.removeEventListener('blur', blur)
    blur()
  }
}
