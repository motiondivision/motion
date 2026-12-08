import { MotionGlobalConfig } from "motion-utils"
import { animateLayout } from "../.."
import { frameData } from "../../frameloop"
import { processFrame } from "../../frameloop/process-frame"

/**
 * data-layout="reflow" animates an element's real width and height, so its
 * content reflows each frame, and moves it with a transform.
 *
 * JSDOM has no layout, so each element's box is mocked. An element written
 * a width or height inline takes that size, as it would in a browser.
 */
interface MockBox {
    left: number
    top: number
    width: number
    height: number
}

function mockLayout(element: HTMLElement, getBox: () => MockBox) {
    const read = () => {
        const box = getBox()
        const { width, height } = element.style
        return {
            ...box,
            width: width ? parseFloat(width) : box.width,
            height: height ? parseFloat(height) : box.height,
        }
    }
    element.getBoundingClientRect = () => {
        const { left, top, width, height } = read()
        return {
            left,
            top,
            width,
            height,
            right: left + width,
            bottom: top + height,
            x: left,
            y: top,
        } as DOMRect
    }
    const define = (key: string, get: () => number) =>
        Object.defineProperty(element, key, { configurable: true, get })
    define("offsetLeft", () => read().left)
    define("offsetTop", () => read().top)
    define("offsetWidth", () => read().width)
    define("offsetHeight", () => read().height)
}

function makeElement(layout: string, box: MockBox, parent = document.body) {
    const element = document.createElement("div")
    element.setAttribute("data-layout", layout)
    parent.appendChild(element)
    const state = { box }
    mockLayout(element, () => state.box)
    return { element, state }
}

const step = (ms: number) => processFrame(frameData.timestamp + ms)

const scaleOf = (transform: string) =>
    /scale\(([^,]+), ([^)]+)\)/.exec(transform)?.slice(1).map(Number)

const translateOf = (transform: string) =>
    /translate\(([-\d.]+)px, ([-\d.]+)px\)/
        .exec(transform)
        ?.slice(1)
        .map(Number) || [0, 0]

describe('data-layout="reflow"', () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        document.body.innerHTML = ""
    })

    const transition = { duration: 1, ease: "linear" as const }

    test("animates the real size instead of scaling", async () => {
        const { element, state } = makeElement("reflow", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })

        const animation = await animateLayout(
            () => (state.box = { left: 0, top: 0, width: 300, height: 50 }),
            transition
        )

        step(16)
        step(500)

        expect(parseFloat(element.style.width)).toBeCloseTo(200, -1)
        expect(parseFloat(element.style.height)).toBeCloseTo(75, -1)
        expect(element.style.boxSizing).toBe("border-box")
        expect(scaleOf(element.style.transform)).toBeUndefined()

        step(600)
        expect(animation.animations[0].state).toBe("finished")

        /**
         * The size it was given is taken away once it's done.
         */
        expect(element.style.width).toBe("")
        expect(element.style.height).toBe("")
        expect(element.style.boxSizing).toBe("")
        expect(element.style.flexGrow).toBe("")
    })

    test("the default mode scales the element", async () => {
        const { element, state } = makeElement("", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })

        await animateLayout(
            () => (state.box = { left: 0, top: 0, width: 300, height: 50 }),
            transition
        )
        step(16)
        step(500)

        expect(element.style.width).toBe("")
        expect(scaleOf(element.style.transform)?.[0]).toBeCloseTo(2 / 3, 1)
    })

    test("puts back inline sizes it wrote over", async () => {
        const { element, state } = makeElement("reflow", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })
        element.style.minWidth = "10px"

        await animateLayout(() => {
            element.style.width = "300px"
            state.box = { left: 0, top: 0, width: 300, height: 100 }
        }, transition)

        step(16)
        step(500)
        expect(parseFloat(element.style.width)).toBeCloseTo(200, -1)
        expect(parseFloat(element.style.minWidth)).toBe(0)

        step(600)
        expect(element.style.width).toBe("300px")
        expect(element.style.minWidth).toBe("10px")
    })

    test("moves the element with a transform", async () => {
        const { element, state } = makeElement("reflow", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })

        await animateLayout(
            () => (state.box = { left: 200, top: 100, width: 300, height: 100 }),
            transition
        )
        step(16)
        step(500)

        /**
         * Its real box starts where its layout is, at 200, 100. Halfway it
         * should be at 100, 50.
         */
        const [x, y] = translateOf(element.style.transform)
        expect(x).toBeCloseTo(-100, -1)
        expect(y).toBeCloseTo(-50, -1)
        expect(parseFloat(element.style.width)).toBeCloseTo(200, -1)
    })

    test("a layout child isn't counter-scaled", async () => {
        const parent = makeElement("reflow", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })
        const child = makeElement(
            "",
            { left: 10, top: 10, width: 50, height: 50 },
            parent.element
        )

        await animateLayout(() => {
            parent.state.box = { left: 0, top: 0, width: 300, height: 100 }
        }, transition)
        step(16)
        step(500)

        expect(parseFloat(parent.element.style.width)).toBeCloseTo(200, -1)
        expect(scaleOf(parent.element.style.transform)).toBeUndefined()
        expect(scaleOf(child.element.style.transform)).toBeUndefined()
    })

    test("a sibling moved by the reflow isn't moved twice", async () => {
        const a = makeElement("reflow", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })
        /**
         * b follows a in the flow, so a's real width places it.
         */
        const b = makeElement("", { left: 0, top: 0, width: 50, height: 50 })
        mockLayout(b.element, () => ({
            ...b.state.box,
            left: a.element.offsetWidth,
        }))

        await animateLayout(() => {
            a.state.box = { left: 0, top: 0, width: 300, height: 100 }
        }, transition)

        step(16)
        step(500)

        /**
         * a is 200 wide, which places b at 200 already: where it should be
         * halfway from 100 to 300.
         */
        expect(parseFloat(a.element.style.width)).toBeCloseTo(200, -1)
        expect(translateOf(b.element.style.transform)[0]).toBeCloseTo(0, -1)
    })

    test("is interrupted from the size it has reached", async () => {
        const { element, state } = makeElement("reflow", {
            left: 0,
            top: 0,
            width: 100,
            height: 100,
        })

        await animateLayout(
            () => (state.box = { left: 0, top: 0, width: 300, height: 100 }),
            transition
        )
        step(16)
        step(500)
        expect(parseFloat(element.style.width)).toBeCloseTo(200, -1)

        /**
         * Back to 100 wide. The new layout is measured without the size
         * the animation wrote, so it heads to 100, from the 200 it's at.
         */
        await animateLayout(() => {
            state.box = { left: 0, top: 0, width: 100, height: 100 }
        }, transition)

        step(16)
        expect(parseFloat(element.style.width)).toBeCloseTo(200, -1)
        step(500)
        expect(parseFloat(element.style.width)).toBeCloseTo(150, -1)

        step(600)
        expect(element.style.width).toBe("")
    })
})
