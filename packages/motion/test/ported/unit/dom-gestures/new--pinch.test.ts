import { drag, isDragActive, motionValue, pinch, styleEffect } from "motion"
import { nextFrame, values } from "../../helpers/dom-drag-utils"

function pointer(
    target: EventTarget,
    type: string,
    pointerId: number,
    clientX: number,
    clientY = 0
) {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, {
        pointerId,
        isPrimary: pointerId === 1,
        button: 0,
        pointerType: "touch",
        clientX,
        clientY,
        pageX: clientX,
        pageY: clientY,
    })
    target.dispatchEvent(event)
}

/**
 * Two touches either side of the origin (JSDOM puts every element's
 * centre there), from 100px apart to 200px apart.
 */
async function spread(element: Element, lift = true) {
    pointer(element, "pointerdown", 1, -50)
    pointer(element, "pointerdown", 2, 50)
    await nextFrame()
    pointer(window, "pointermove", 1, -100)
    pointer(window, "pointermove", 2, 100)
    await nextFrame()
    if (lift) {
        pointer(window, "pointerup", 1, -100)
        pointer(window, "pointerup", 2, 100)
        await nextFrame()
    }
}

let stops: VoidFunction[] = []
let element: HTMLElement

beforeEach(() => {
    element = document.createElement("div")
    document.body.appendChild(element)
})

afterEach(() => {
    stops.forEach((stop) => stop())
    stops = []
    document.body.innerHTML = ""
})

const scaleOf = (el: HTMLElement) => {
    const match = /scale\(([^)]+)\)/.exec(el.style.transform)
    return match ? parseFloat(match[1]) : 1
}

describe("pinch", () => {
    test("scales the element with the finger spread", async () => {
        stops.push(pinch(element))
        await spread(element)
        expect(scaleOf(element)).toBeCloseTo(2)
    })

    test("sets touch-action and restores it on stop", () => {
        element.style.touchAction = "pan-y"
        const stop = pinch(element)
        expect(element.style.touchAction).toBe("none")
        stop()
        expect(element.style.touchAction).toBe("pan-y")
    })

    test("calls the start callback and the returned handlers with info", async () => {
        const events: string[] = []
        let last: any
        stops.push(
            pinch(element, (el, event) => {
                events.push("start:" + event.type + ":" + (el === element))
                return {
                    onPinch: (_, info) => (last = info),
                    onComplete: (event, info) => {
                        events.push("end:" + event.type)
                        last = info
                    },
                }
            })
        )
        await spread(element)
        expect(events).toEqual(["start:pointerdown:true", "end:pointerup"])
        expect(last.scale).toBeCloseTo(2)
        expect(last.offset).toEqual({ x: 0, y: 0 })
    })

    test("a returned function is called when the pinch ends", async () => {
        const end = vi.fn()
        stops.push(pinch(element, () => end))
        await spread(element)
        expect(end).toHaveBeenCalledTimes(1)
        expect(end.mock.calls[0][1].scale).toBeCloseTo(2)
    })

    test("stop() during a pinch calls the end callback once", async () => {
        const end = vi.fn()
        const stop = pinch(element, () => end)
        await spread(element, false)
        stop()
        stop()
        expect(end).toHaveBeenCalledTimes(1)
    })

    test("scale resists past max, then springs back", async () => {
        stops.push(pinch(element, { scale: { max: 1.5 }, rotate: false }))
        await spread(element, false)
        expect(scaleOf(element)).toBeCloseTo(1.5 + 0.5 * 0.35)
        pointer(window, "pointerup", 1, -100)
        pointer(window, "pointerup", 2, 100)
        await new Promise((resolve) => setTimeout(resolve, 1200))
        expect(scaleOf(element)).toBeCloseTo(1.5, 2)
    })

    test("elastic: 0 stops at the limit", async () => {
        stops.push(pinch(element, { scale: { max: 1.5 }, elastic: 0 }))
        await spread(element, false)
        expect(scaleOf(element)).toBeCloseTo(1.5)
        pointer(window, "pointerup", 1, -100)
        pointer(window, "pointerup", 2, 100)
    })

    test("rotates with the fingers", async () => {
        let info: any
        stops.push(pinch(element, () => ({ onPinch: (_, i) => (info = i) })))
        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        await nextFrame()
        pointer(window, "pointermove", 1, 0, -50)
        pointer(window, "pointermove", 2, 0, 50)
        await nextFrame()
        expect(info.rotate).toBeCloseTo(90)
        expect(element.style.transform).toContain("rotate(90deg)")
        pointer(window, "pointerup", 1, 0)
        pointer(window, "pointerup", 2, 0)
    })

    test("the midpoint moving pans the element", async () => {
        stops.push(pinch(element))
        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        await nextFrame()
        pointer(window, "pointermove", 1, 0, 20)
        pointer(window, "pointermove", 2, 100, 20)
        await nextFrame()
        expect(values(element)).toEqual({ x: 50, y: 20 })
        pointer(window, "pointerup", 1, 0)
        pointer(window, "pointerup", 2, 100)
    })

    test("pan: false keeps x and y", async () => {
        stops.push(pinch(element, { pan: false }))
        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        await nextFrame()
        pointer(window, "pointermove", 1, 0, 20)
        pointer(window, "pointermove", 2, 200, 20)
        await nextFrame()
        expect(values(element)).toEqual({ x: 0, y: 0 })
        expect(scaleOf(element)).toBeCloseTo(2)
        pointer(window, "pointerup", 1, 0)
        pointer(window, "pointerup", 2, 200)
    })

    test("the first touch must be on the element, the second anywhere", async () => {
        const start = vi.fn()
        stops.push(pinch(element, start))
        pointer(document.body, "pointerdown", 1, -50)
        pointer(document.body, "pointerdown", 2, 50)
        expect(start).not.toHaveBeenCalled()
        pointer(window, "pointerup", 1, -50)
        pointer(window, "pointerup", 2, 50)

        pointer(element, "pointerdown", 1, -50)
        pointer(document.body, "pointerdown", 2, 50)
        expect(start).toHaveBeenCalledTimes(1)
        pointer(window, "pointerup", 1, -50)
        pointer(window, "pointerup", 2, 50)
    })

    test("holds the drag lock while pinching", async () => {
        stops.push(pinch(element))
        pointer(element, "pointerdown", 1, -50)
        pointer(element, "pointerdown", 2, 50)
        expect(isDragActive()).toBe(true)
        pointer(window, "pointerup", 1, -50)
        expect(isDragActive()).toBe(false)
        pointer(window, "pointerup", 2, 50)
    })

    test("ctrl + wheel scales around the cursor and ends after a pause", async () => {
        const events: string[] = []
        stops.push(
            pinch(element, () => (event) => events.push("end:" + event.type))
        )
        const wheel = new WheelEvent("wheel", {
            deltaY: -50,
            ctrlKey: true,
            cancelable: true,
        })
        element.dispatchEvent(wheel)
        expect(wheel.defaultPrevented).toBe(true)
        await nextFrame()
        expect(scaleOf(element)).toBeCloseTo(Math.exp(0.5))
        await new Promise((resolve) => setTimeout(resolve, 250))
        await nextFrame()
        expect(events).toEqual(["end:wheel"])
    })

    test("moves values bound with styleEffect", async () => {
        const scale = motionValue(1)
        stops.push(styleEffect(element, { scale }))
        stops.push(pinch(element))
        await spread(element)
        expect(scale.get()).toBeCloseTo(2)
    })

    test("with drag(), dragging follows the pinch and carries on after it", async () => {
        stops.push(drag(element, { momentum: false }))
        stops.push(pinch(element, { scale: false, rotate: false }))
        const send = (type: string, id: number, x: number) =>
            pointer(type === "pointerdown" ? element : window, type, id, x)

        // The first touch drags 20px
        send("pointerdown", 1, 0)
        send("pointermove", 1, 10)
        await nextFrame()
        send("pointermove", 1, 20)
        await nextFrame()
        expect(values(element).x).toBe(20)

        // A second touch pinches: the midpoint moves 10px right
        send("pointerdown", 2, 40)
        await nextFrame()
        send("pointermove", 2, 60)
        await nextFrame()
        expect(values(element).x).toBe(30)

        // Lifting it hands back to drag, without a jump
        send("pointerup", 2, 60)
        await nextFrame()
        send("pointermove", 1, 30)
        await nextFrame()
        expect(values(element).x).toBe(40)
        send("pointerup", 1, 30)
    })
})
