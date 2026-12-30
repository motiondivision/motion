import { nextFrame, pointer } from "../../drag/__tests__/utils"
import { PanSession } from "../PanSession"
import type { PanInfo } from "../types"

/**
 * JSDOM never scrolls, so drive window.scrollX/Y by hand and fire the
 * scroll event ourselves. Browsers update scrollY synchronously but only
 * dispatch the scroll event in the next frame's rendering steps, so a
 * pointermove handled in between already includes the new scroll in its
 * pageX/pageY.
 */
function setWindowScroll(x: number, y: number) {
    Object.defineProperty(window, "scrollX", { value: x, configurable: true })
    Object.defineProperty(window, "scrollY", { value: y, configurable: true })
}

function fireWindowScroll() {
    window.dispatchEvent(new Event("scroll"))
}

describe("PanSession window scroll compensation", () => {
    let session: PanSession | undefined
    let points: PanInfo["point"][]

    beforeEach(() => {
        setWindowScroll(0, 0)
        points = []
        const element = document.createElement("div")
        document.body.appendChild(element)

        const down = new Event("pointerdown") as PointerEvent
        Object.assign(down, {
            isPrimary: true,
            button: 0,
            pageX: 100,
            pageY: 100,
        })

        session = new PanSession(
            down,
            { onMove: (_, { point }) => points.push({ ...point }) },
            { element }
        )
    })

    afterEach(() => {
        session?.end()
        session = undefined
        setWindowScroll(0, 0)
        document.body.innerHTML = ""
    })

    const lastPoint = () => points[points.length - 1]

    test("keeps the point under a stationary pointer while the window scrolls", async () => {
        pointer(window, "pointermove", 100, 150)
        await nextFrame()
        expect(lastPoint()).toEqual({ x: 100, y: 150 })

        setWindowScroll(0, 100)
        fireWindowScroll()
        await nextFrame()

        expect(lastPoint()).toEqual({ x: 100, y: 250 })
    })

    test("doesn't count a scroll twice when a pointermove already includes it", async () => {
        pointer(window, "pointermove", 100, 150)
        await nextFrame()

        // The window scrolls by 100px, then a pointermove (pointer held
        // still) is handled before the scroll event fires. Its pageY
        // already includes the new scroll.
        setWindowScroll(0, 100)
        pointer(window, "pointermove", 100, 250)
        fireWindowScroll()
        await nextFrame()

        expect(lastPoint()).toEqual({ x: 100, y: 250 })
    })

    test("doesn't count a horizontal scroll twice either", async () => {
        pointer(window, "pointermove", 150, 100)
        await nextFrame()

        setWindowScroll(40, 0)
        pointer(window, "pointermove", 190, 100)
        fireWindowScroll()
        await nextFrame()

        expect(lastPoint()).toEqual({ x: 190, y: 100 })
    })

    test("compensates only the scroll after the last pointermove", async () => {
        pointer(window, "pointermove", 100, 150)
        await nextFrame()

        // 100px of scroll lands in the pointermove, 30px more arrives
        // before the scroll event.
        setWindowScroll(0, 100)
        pointer(window, "pointermove", 100, 250)
        setWindowScroll(0, 130)
        fireWindowScroll()
        await nextFrame()

        expect(lastPoint()).toEqual({ x: 100, y: 280 })

        // Later scrolls with the pointer held still are still compensated
        setWindowScroll(0, 180)
        fireWindowScroll()
        await nextFrame()

        expect(lastPoint()).toEqual({ x: 100, y: 330 })
    })

    test("doesn't drift over repeated scroll and pointermove rounds", async () => {
        pointer(window, "pointermove", 100, 150)
        await nextFrame()

        // Pointer held at clientY 150 while the page keeps scrolling,
        // with each pointermove handled before its scroll event.
        for (let scrollY = 20; scrollY <= 200; scrollY += 20) {
            setWindowScroll(0, scrollY)
            pointer(window, "pointermove", 100, 150 + scrollY)
            fireWindowScroll()
            await nextFrame()
            expect(lastPoint().y).toBe(150 + scrollY)
        }
    })
})

describe("PanSession release velocity", () => {
    let now = 0
    let session: PanSession | undefined

    beforeEach(() => {
        jest.spyOn(performance, "now").mockImplementation(() => now)
    })

    afterEach(() => {
        session?.end()
        session = undefined
        jest.restoreAllMocks()
    })

    /**
     * #1747: with the frameloop idle, frameData.timestamp is the time of
     * the last frame that ran, which can be seconds old. A flick from a
     * standstill measured from that stale time reported ~0 velocity.
     */
    test("a fast flick after the frameloop went idle keeps its velocity", async () => {
        // Run a frame, then let the frameloop sit idle for a second
        now = 1000
        await nextFrame()
        now = 2000

        let velocity = { x: 0, y: 0 }
        const down = new Event("pointerdown") as PointerEvent
        Object.assign(down, {
            isPrimary: true,
            button: 0,
            pageX: 0,
            pageY: 500,
        })
        session = new PanSession(down, {
            onEnd: (_, info) => (velocity = info.velocity),
        })

        // One 80px move 16ms later, then release
        now = 2016
        pointer(window, "pointermove", 0, 420)
        await nextFrame()
        pointer(window, "pointerup", 0, 420)

        // 80px in 16ms is -5000px/s
        expect(velocity.y).toBeCloseTo(-5000)
    })
})

describe("PanSession lifecycle", () => {
    let session: PanSession | undefined

    afterEach(() => {
        session?.end()
        session = undefined
    })

    const press = () => {
        const down = new Event("pointerdown") as PointerEvent
        Object.assign(down, {
            isPrimary: true,
            button: 0,
            pageX: 100,
            pageY: 100,
        })
        return down
    }

    test("a queued move and release use the latest handlers", () => {
        const initial = jest.fn()
        const onMove = jest.fn()
        const onEnd = jest.fn()
        session = new PanSession(press(), { onMove: initial })

        pointer(window, "pointermove", 130, 100)
        session.updateHandlers({ onMove, onEnd })
        pointer(window, "pointerup", 130, 100)

        expect(initial).not.toHaveBeenCalled()
        expect(onMove).toHaveBeenCalledTimes(1)
        expect(onEnd).toHaveBeenCalledTimes(1)
    })

    test("end cancels a queued move and removes the release listener", async () => {
        const onMove = jest.fn()
        const onEnd = jest.fn()
        session = new PanSession(press(), { onMove, onEnd })
        pointer(window, "pointermove", 140, 100)
        session.end()
        pointer(window, "pointerup", 140, 100)
        await nextFrame()
        expect(onMove).not.toHaveBeenCalled()
        expect(onEnd).not.toHaveBeenCalled()
    })

    test("starts panning from the event, without waiting for a move", () => {
        const onStart = jest.fn()
        session = new PanSession(press(), { onStart }, { immediate: true })

        expect(onStart).toBeCalledTimes(1)
        expect(onStart.mock.calls[0][1].point).toEqual({ x: 100, y: 100 })
        expect(onStart.mock.calls[0][1].offset).toEqual({ x: 0, y: 0 })
    })

    test("ends on release, even if the pointer never moved", () => {
        const onEnd = jest.fn()
        const onSessionEnd = jest.fn()
        session = new PanSession(
            press(),
            { onEnd, onSessionEnd },
            { immediate: true }
        )

        pointer(window, "pointerup", 100, 100)

        expect(onEnd).toBeCalledTimes(1)
        expect(onSessionEnd).toBeCalledTimes(1)
    })

    test("measures moves from the event", async () => {
        const onMove = jest.fn()
        session = new PanSession(press(), { onMove }, { immediate: true })

        pointer(window, "pointermove", 101, 110)
        await nextFrame()

        expect(onMove).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ offset: { x: 1, y: 10 } })
        )
    })
})

/**
 * #4156: Touch and mouse can each be primary at once. A release by
 * another pointer mustn't end the session, or move its point.
 */
describe("PanSession with a second pointer", () => {
    const send = (
        type: string,
        pointerType: string,
        pointerId: number,
        pageX: number
    ) => {
        const event = new Event(type, {
            bubbles: true,
            cancelable: true,
        }) as PointerEvent
        Object.assign(event, {
            isPrimary: true,
            button: 0,
            pointerType,
            pointerId,
            pageX,
            pageY: 100,
        })
        window.dispatchEvent(event)
        return event
    }

    test("only prevents selection for mouse drags inside a scroller", () => {
        const scroller = document.createElement("div")
        scroller.style.overflowY = "auto"
        const element = scroller.appendChild(document.createElement("div"))
        const down = send("pointerdown", "mouse", 1, 100)
        const drag = new PanSession(down, {}, { element, immediate: true })
        expect(down.defaultPrevented).toBe(false)
        expect(send("pointermove", "mouse", 2, 105).defaultPrevented).toBe(
            false
        )
        expect(send("pointermove", "mouse", 1, 105).defaultPrevented).toBe(true)
        drag.end()

        const touch = new PanSession(
            send("pointerdown", "touch", 2, 100),
            {},
            { element }
        )
        expect(send("pointermove", "touch", 2, 105).defaultPrevented).toBe(
            false
        )
        touch.end()

        const outside = new PanSession(down, {}, { element: scroller })
        expect(send("pointermove", "mouse", 1, 105).defaultPrevented).toBe(
            false
        )
        outside.end()

        const pan = new PanSession(down, {})
        expect(send("pointermove", "mouse", 1, 105).defaultPrevented).toBe(
            false
        )
        pan.end()
    })

    test("only ends on the release of the pointer that started it", async () => {
        const down = new Event("pointerdown") as PointerEvent
        Object.assign(down, {
            isPrimary: true,
            button: 0,
            pointerType: "touch",
            pointerId: 2,
            pageX: 100,
            pageY: 100,
        })

        const ends: Array<[number, number]> = []
        const moves: number[] = []
        const session = new PanSession(down, {
            onMove: (_, { offset }) => moves.push(offset.x),
            onEnd: (event, { offset }) =>
                ends.push([(event as PointerEvent).pointerId, offset.x]),
        })

        send("pointermove", "touch", 2, 135)
        await nextFrame()

        send("pointerdown", "mouse", 1, 320)
        send("pointermove", "mouse", 1, 330)
        send("pointerup", "mouse", 1, 320)
        await nextFrame()

        expect(ends).toEqual([])
        expect(moves[moves.length - 1]).toBe(35)

        send("pointerup", "touch", 2, 135)
        expect(ends).toEqual([[2, 35]])

        session.end()
    })

    test("ends on any release when the starting event has no pointerId", () => {
        const down = new Event("pointerdown") as PointerEvent
        Object.assign(down, {
            isPrimary: true,
            button: 0,
            pageX: 100,
            pageY: 100,
        })

        const onSessionEnd = jest.fn()
        const session = new PanSession(down, { onSessionEnd })

        send("pointermove", "mouse", 1, 120)
        send("pointerup", "mouse", 1, 120)

        expect(onSessionEnd).toHaveBeenCalledTimes(1)
        session.end()
    })
})
