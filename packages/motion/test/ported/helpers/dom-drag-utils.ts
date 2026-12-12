/**
 * Port of packages/motion-dom/src/gestures/drag/__tests__/utils.ts.
 * The original `getValue`/`values` helpers read motion values through
 * visualElementStore (visual element internals) and are not ported:
 * tests that used them were dropped.
 */
import { frame } from "motion"

export interface Point {
  x: number
  y: number
}

/**
 * JSDOM doesn't support PointerEvent or layout, so fake pointer events
 * with a page point. The pan session reads `pageX`/`pageY`.
 */
export function pointer(
  target: EventTarget,
  type: string,
  pageX = 0,
  pageY = 0
) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { isPrimary: true, button: 0, pageX, pageY })
  target.dispatchEvent(event)
}

export const nextFrame = () =>
  new Promise<void>((resolve) => frame.postRender(() => resolve()))

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
}

export function deferred<T = void>(): Deferred<T> {
  const def = {} as Deferred<T>
  def.promise = new Promise<T>((resolve) => {
    def.resolve = resolve
  })
  return def
}

/**
 * Mirrors the React suite's `drag(element, trigger).to(x, y).end()` helper:
 * press at the origin, move the pointer to each point (waiting a frame
 * each time) and release over the dragged element at the last point.
 */
export function gesture(element: Element, trigger: Element = element) {
  const last: Point = { x: 0, y: 0 }
  pointer(trigger, "pointerdown", 0, 0)

  const controls = {
    to: async (x: number, y: number) => {
      last.x = x
      last.y = y
      pointer(document.body, "pointermove", x, y)
      await nextFrame()
      return controls
    },
    end: (target: Element = element) => {
      pointer(target, "pointerup", last.x, last.y)
    },
  }

  return controls
}

export function createElement(
  tag = "div",
  parent: Element = document.body
): HTMLElement {
  const element = document.createElement(tag)
  parent.appendChild(element)
  return element
}

/**
 * Read the `x`/`y` translation drag() applied. The original helper read the
 * element's motion values through visualElementStore (an internal); this
 * port reads the same values from the rendered `style.transform`, so call
 * it after the frame has rendered (e.g. after `await nextFrame()`).
 */
export function values(element: Element) {
  const transform = (element as HTMLElement).style.transform || ""
  const read = (fn: string) => {
    const m = transform.match(new RegExp(`${fn}\\(([^)]*)\\)`))
    return m ? m[1].split(",").map((v) => parseFloat(v)) : undefined
  }
  let x = read("translateX")?.[0]
  let y = read("translateY")?.[0]
  const both = read("translate3d") || read("translate")
  if (both) {
    x ??= both[0]
    y ??= both[1]
  }
  return { x: x || 0, y: y || 0 }
}
