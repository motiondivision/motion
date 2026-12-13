/**
 * Two touches that start at the same point give a start distance of 0:
 * the scale must stay finite and follow the first spread.
 */
import { pinch } from "motion"
import { nextFrame } from "../../helpers/dom-drag-utils"

function pointer(
    target: EventTarget,
    type: string,
    pointerId: number,
    x: number
) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, {
        pointerId,
        isPrimary: pointerId === 1,
        button: 0,
        pointerType: "touch",
        clientX: x,
        clientY: 0,
        pageX: x,
        pageY: 0,
    })
    target.dispatchEvent(event)
}

test("touches at one point never give an infinite scale", async () => {
    const el = document.body.appendChild(document.createElement("div"))
    const scales: number[] = []
    const stop = pinch(el, () => ({
        onPinch: (_, info) => void scales.push(info.scale),
    }))
    pointer(el, "pointerdown", 1, 0)
    pointer(el, "pointerdown", 2, 0)
    await nextFrame()
    pointer(window, "pointermove", 2, 50)
    await nextFrame()
    pointer(window, "pointermove", 2, 100)
    await nextFrame()
    expect(scales.every(Number.isFinite)).toBe(true)
    expect(el.style.transform).not.toMatch(/Infinity|NaN/)
    expect(scales[scales.length - 1]).toBeCloseTo(2)
    pointer(window, "pointerup", 1, 0)
    pointer(window, "pointerup", 2, 100)
    stop()
})
