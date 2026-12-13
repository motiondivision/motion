/**
 * Review R3: a press follows the pointer that started it. Other pointers
 * (a second finger) lifting or cancelling must not end it.
 * Spec 21 §22: "filters out secondary pointer events, like ... a second
 * touch point".
 */
import { press } from "motion"

const pointer = (
    target: EventTarget,
    type: string,
    pointerId: number,
    isPrimary: boolean
) => {
    const event = new (globalThis.PointerEvent || MouseEvent)("pointer" + type, {
        bubbles: true,
        isPrimary,
        pointerId,
        pointerType: "touch",
    } as any)
    Object.defineProperty(event, "pointerId", { value: pointerId })
    Object.defineProperty(event, "isPrimary", { value: isPrimary })
    Object.defineProperty(event, "pointerType", { value: "touch" })
    target.dispatchEvent(event)
}

afterEach(() => {
    document.body.innerHTML = ""
})

describe("press with a second touch point", () => {
    test("a second finger lifting does not end the press", () => {
        const el = document.body.appendChild(document.createElement("div"))
        const ends: boolean[] = []
        press(el, () => (_, { success }) => void ends.push(success))

        pointer(el, "down", 1, true)
        pointer(el, "down", 2, false)
        pointer(el, "up", 2, false)

        // The first finger is still down: no end yet
        expect(ends).toEqual([])

        pointer(el, "up", 1, true)
        expect(ends).toEqual([true])
    })

    test("a second finger's pointercancel does not cancel the press", () => {
        const el = document.body.appendChild(document.createElement("div"))
        const ends: boolean[] = []
        press(el, () => (_, { success }) => void ends.push(success))

        pointer(el, "down", 1, true)
        pointer(window, "cancel", 2, false)
        expect(ends).toEqual([])

        pointer(el, "up", 1, true)
        expect(ends).toEqual([true])
    })
})
