/**
 * Review R3: keyboard presses only work after a `focus` event fires once
 * `press()` is attached. An element that already has focus when `press()`
 * is called (autofocus, or React re-creating the gesture when `tap`
 * options change while the element is focused) ignores Enter.
 * Spec 21 §28: "While the element has focus, Enter keydown starts the press".
 */
import { press } from "motion"

// jsdom has no PointerEvent; keyboard presses dispatch pointer events
if (typeof (globalThis as any).PointerEvent === "undefined") {
    ;(globalThis as any).PointerEvent = class extends MouseEvent {
        isPrimary: boolean
        constructor(type: string, init: any = {}) {
            super(type, init)
            this.isPrimary = init.isPrimary ?? true
        }
    }
}

afterEach(() => {
    document.body.innerHTML = ""
})

const key = (el: Element, type: string) =>
    el.dispatchEvent(new KeyboardEvent(type, { key: "Enter", bubbles: true }))

test("Enter presses an element that was focused before press() was called", () => {
    const el = document.body.appendChild(document.createElement("div"))
    el.tabIndex = 0
    el.focus()
    expect(document.activeElement).toBe(el)

    const log: string[] = []
    press(el, () => {
        log.push("start")
        return (_, { success }) => void log.push("end:" + success)
    })

    key(el, "keydown")
    key(el, "keyup")
    expect(log).toEqual(["start", "end:true"])
})

test("Enter still works after press() is re-created on a focused element", () => {
    const el = document.body.appendChild(document.createElement("button"))
    const log: string[] = []
    const start = () => {
        log.push("start")
        return () => void log.push("end")
    }
    const cancel = press(el, start)
    el.focus()
    // Options changed: the gesture is replaced while the element has focus
    cancel()
    press(el, start)

    key(el, "keydown")
    key(el, "keyup")
    expect(log).toEqual(["start", "end"])
})
