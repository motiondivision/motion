/**
 * Port of packages/framer-motion/src/events/__tests__/utils/event-helpers.ts
 */
export const enableTouchEvents = () => {
  const originalEvents = {
    ontouchstart: (window as any).ontouchstart,
  }
  ;(window as any).ontouchstart = null

  return () => {
    ;(window as any).ontouchstart = originalEvents.ontouchstart
  }
}

export const enablePointerEvents = () => {
  const originalEvents = {
    onpointerdown: window.onpointerdown,
  }
  window.onpointerdown = null

  return () => {
    window.onpointerdown = originalEvents.onpointerdown
  }
}
