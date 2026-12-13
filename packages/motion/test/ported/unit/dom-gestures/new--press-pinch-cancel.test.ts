/**
 * Spec 21 §69: "A pinch is never a press." A pinch on an element that also
 * has `press` ends the press as a cancel, even though the press follows only
 * the pointer that started it.
 */
import { pinch, press } from "motion"
import { nextFrame } from "../../helpers/dom-drag-utils"

function pointer(
    target: EventTarget,
    type: string,
    pointerId: number,
    clientX: number
) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, {
        pointerId,
        isPrimary: pointerId === 1,
        button: 0,
        pointerType: "touch",
        clientX,
        clientY: 0,
        pageX: clientX,
        pageY: 0,
    })
    target.dispatchEvent(event)
}

afterEach(() => {
    document.body.innerHTML = ""
})

const setup = () => {
    const el = document.body.appendChild(document.createElement("div"))
    const ends: boolean[] = []
    const stops = [
        pinch(el),
        press(el, () => (_, { success }) => void ends.push(success)),
    ]
    return { el, ends, stop: () => stops.forEach((s) => s()) }
}

test("a pinch cancels the press when the fingers move", async () => {
    const { el, ends, stop } = setup()
    pointer(el, "pointerdown", 1, -50)
    pointer(el, "pointerdown", 2, 50)
    await nextFrame()
    pointer(window, "pointermove", 1, -100)
    pointer(window, "pointermove", 2, 100)
    expect(ends).toEqual([false])
    pointer(window, "pointerup", 1, -100)
    pointer(window, "pointerup", 2, 100)
    expect(ends).toEqual([false])
    stop()
})

test("a pinch cancels the press when the fingers lift without moving", async () => {
    const { el, ends, stop } = setup()
    pointer(el, "pointerdown", 1, -50)
    pointer(el, "pointerdown", 2, 50)
    await nextFrame()
    pointer(el, "pointerup", 2, 50)
    pointer(el, "pointerup", 1, -50)
    expect(ends).toEqual([false])
    stop()
})
