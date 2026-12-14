import "../ported/helpers/preload-features"
import { act, useState } from "react"
import {
    animateLayout,
    frameData,
    MotionConfig,
    MotionGlobalConfig,
    motion,
    processFrame,
} from "motion/react"
import { render } from "../ported/helpers/jest-setup"

/**
 * Layout transitions, as Motion 15 resolves them for both `animateLayout()`
 * and `motion.div layout` (one projection node serves both there):
 *
 * - Reduced motion makes a layout animation instant. An element without a
 *   motion component follows the device setting (Motion 15's HTMLNode).
 * - `mass: "auto"` gives a spring a mass from the element's size: 1 for a
 *   300px square, 0.25 to 2, with damping scaled by its square root, and
 *   the stiffness and damping its spring has with a mass of 1 (so a
 *   `visualDuration` or `duration` spring keeps its own).
 *
 * JSDOM has no layout: boxes come from `data-left`, `data-size`.
 */
const rect = function (this: HTMLElement) {
    const left = Number(this.dataset.left || 0)
    const size = Number(this.dataset.size || 100)
    return {
        x: left,
        y: 0,
        left,
        top: 0,
        width: size,
        height: size,
        right: left + size,
        bottom: size,
        toJSON() {},
    } as DOMRect
}

const step = (ms: number) => processFrame(frameData.timestamp + ms)

const frames = async (count: number) => {
    for (let i = 0; i < count; i++) await act(async () => step(1000 / 60))
}

const translateX = (element: HTMLElement) => {
    const match = /translate(?:X|3d)?\((-?[\d.e+-]+)px/.exec(
        element.style.transform
    )
    return match ? Number(match[1]) : 0
}

const mockReducedMotion = (matches: boolean) => {
    ;(window as any).matchMedia = (query: string) => ({
        matches: matches && !query.includes("no-preference"),
        media: query,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
    })
}

/**
 * Where a 0 -> 100px layout change of an element of `size` is shown
 * after 100ms, with `transition`, through `animateLayout()`.
 */
const vanillaAt100ms = async (size: number, transition: any) => {
    const element = document.createElement("div")
    element.setAttribute("data-layout", "")
    element.dataset.size = String(size)
    document.body.appendChild(element)
    await animateLayout(() => {
        element.dataset.left = "100"
    }, transition)
    step(0)
    step(100)
    const x = translateX(element)
    element.remove()
    return x
}

let move: VoidFunction

function Box({ size, transition }: { size: number; transition: any }) {
    const [moved, setMoved] = useState(false)
    move = () => setMoved(true)
    return (
        <motion.div
            id="box"
            layout
            transition={transition}
            data-size={size}
            data-left={moved ? 100 : 0}
        />
    )
}

/**
 * The same, through `motion.div layout`.
 */
const reactAt100ms = async (
    size: number,
    transition: any,
    reducedMotion?: "user" | "always"
) => {
    const { unmount } = render(
        <MotionConfig reducedMotion={reducedMotion ?? "never"}>
            <Box size={size} transition={transition} />
        </MotionConfig>
    )
    await frames(2)
    await act(async () => move())
    await act(async () => {
        await Promise.resolve()
        await Promise.resolve()
    })
    step(0)
    step(100)
    const x = translateX(document.getElementById("box")!)
    unmount()
    return x
}

const physics = { type: "spring", stiffness: 400, damping: 30 }
const visual = { type: "spring", visualDuration: 0.45, bounce: 0.2 }
const timed = { type: "spring", duration: 0.5, bounce: 0.2 }

describe.each([
    ["animateLayout()", vanillaAt100ms],
    ["motion.div layout", reactAt100ms],
])("layout transitions through %s, as in Motion 15", (_, at100ms) => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
            rect
        )
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        vi.restoreAllMocks()
        delete (window as any).matchMedia
        document.body.innerHTML = ""
    })

    test("animates (the comparisons below need a moving element)", async () => {
        const x = await at100ms(100, { duration: 1, ease: "linear" })
        expect(x).toBeCloseTo(-90, 0)
    })

    test('mass: "auto" is 1 for a 300px square', async () => {
        const auto = await at100ms(300, { ...physics, mass: "auto" })
        const one = await at100ms(300, { ...physics, mass: 1 })
        expect(auto).not.toBe(0)
        expect(auto).toBeCloseTo(one, 3)
    })

    test('mass: "auto" is 0.25 for small elements, with damping scaled by its square root', async () => {
        const auto = await at100ms(30, { ...physics, mass: "auto" })
        const quarter = await at100ms(30, {
            ...physics,
            damping: 15,
            mass: 0.25,
        })
        expect(auto).toBeCloseTo(quarter, 3)
    })

    test('mass: "auto" is 2 for big elements', async () => {
        const auto = await at100ms(2000, { ...physics, mass: "auto" })
        const two = await at100ms(2000, {
            ...physics,
            damping: 30 * Math.SQRT2,
            mass: 2,
        })
        expect(auto).toBeCloseTo(two, 3)
    })

    test('mass: "auto" keeps the stiffness and damping of a visualDuration spring', async () => {
        const auto = await at100ms(300, { ...visual, mass: "auto" })
        const one = await at100ms(300, visual)
        expect(auto).not.toBe(0)
        expect(auto).toBeCloseTo(one, 3)
    })

    test('mass: "auto" keeps the stiffness and damping of a duration spring', async () => {
        const auto = await at100ms(300, { ...timed, mass: "auto" })
        const one = await at100ms(300, timed)
        expect(auto).not.toBe(0)
        expect(auto).toBeCloseTo(one, 1)
    })
})

describe("reduced motion in layout animations, as in Motion 15", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
            rect
        )
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        vi.restoreAllMocks()
        delete (window as any).matchMedia
        document.body.innerHTML = ""
    })

    const linear = { duration: 1, ease: "linear" }

    test("animateLayout() follows the device setting", async () => {
        mockReducedMotion(true)
        expect(await vanillaAt100ms(100, linear)).toBe(0)
        mockReducedMotion(false)
        expect(await vanillaAt100ms(100, linear)).toBeCloseTo(-90, 0)
    })

    test('motion.div layout follows MotionConfig reducedMotion="user"', async () => {
        mockReducedMotion(true)
        expect(await reactAt100ms(100, linear, "user")).toBe(0)
        mockReducedMotion(false)
        expect(await reactAt100ms(100, linear, "user")).toBeCloseTo(-90, 0)
    })

    test('motion.div layout with reducedMotion="always" is instant', async () => {
        expect(await reactAt100ms(100, linear, "always")).toBe(0)
    })

    test("motion.div layout ignores the device setting by default", async () => {
        mockReducedMotion(true)
        expect(await reactAt100ms(100, linear)).toBeCloseTo(-90, 0)
    })
})

describe("animateLayout() through the shared commit", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
            rect
        )
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        vi.restoreAllMocks()
        document.body.innerHTML = ""
    })

    const track = (value = "") => {
        const element = document.createElement("div")
        element.setAttribute("data-layout", value)
        document.body.appendChild(element)
        return element
    }

    test("the controls of a call only reach its own elements, also with an equal transition", async () => {
        const a = track()
        const b = track()
        const first = animateLayout(a, () => (a.dataset.left = "100"), {
            duration: 1,
            ease: "linear",
        })
        const second = animateLayout(b, () => (b.dataset.left = "100"), {
            duration: 1,
            ease: "linear",
        })
        const [controls] = await Promise.all([first, second])
        step(0)
        step(100)
        controls.stop()
        step(100)
        expect(translateX(a)).toBeCloseTo(-90, 0)
        expect(translateX(b)).toBeCloseTo(-80, 0)
    })

    test('data-layout="true" animates both axes', async () => {
        const element = track("true")
        element.dataset.size = "100"
        await animateLayout(() => (element.dataset.left = "100"), {
            duration: 1,
            ease: "linear",
        })
        step(0)
        step(100)
        expect(translateX(element)).toBeCloseTo(-90, 0)
    })

    /**
     * The page scroll a measure reads stays inside the layout code: a bare
     * `scrollY = ...` would replace `window.scrollY` with a frozen value.
     */
    test("a measure leaves window.scrollX and window.scrollY alone", async () => {
        const { scrollX, scrollY } = window
        const root = document.documentElement
        Object.defineProperty(root, "scrollLeft", { value: 30, configurable: true })
        Object.defineProperty(root, "scrollTop", { value: 500, configurable: true })
        const element = track()
        try {
            await animateLayout(() => (element.dataset.left = "100"), {
                duration: 1,
            })
        } finally {
            delete (root as any).scrollLeft
            delete (root as any).scrollTop
        }
        expect(window.scrollX).toBe(scrollX)
        expect(window.scrollY).toBe(scrollY)
    })

    /**
     * A page without a doctype scrolls its body, not its root element.
     */
    test("on a scrolled page in quirks mode, a node in the viewport gets will-change", async () => {
        Object.defineProperty(document.body, "scrollTop", {
            value: 5000,
            configurable: true,
        })
        const element = track()
        try {
            await animateLayout(() => (element.dataset.left = "100"), {
                duration: 1,
            })
            step(0)
            step(100)
            expect(element.style.willChange).toBe("transform")
        } finally {
            delete (document.body as any).scrollTop
        }
    })
})

describe("the element's own transform in a layout animation, as in Motion 15", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
            function (this: HTMLElement) {
                const size = Number(this.dataset.size || 100)
                return {
                    x: 0,
                    y: 0,
                    left: 0,
                    top: 0,
                    width: size,
                    height: 100,
                    right: size,
                    bottom: 100,
                    toJSON() {},
                } as DOMRect
            }
        )
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        vi.restoreAllMocks()
        document.body.innerHTML = ""
    })

    let grow: VoidFunction

    function Rotated({ style }: { style: any }) {
        const [big, setBig] = useState(false)
        grow = () => setBig(true)
        return (
            <motion.div
                id="box"
                layout
                transition={{ duration: 1, ease: () => 0.5 }}
                data-size={big ? 300 : 100}
                style={style}
            />
        )
    }

    const midway = async (style: any) => {
        render(<Rotated style={style} />)
        await frames(2)
        await act(async () => grow())
        await act(async () => {
            await Promise.resolve()
            await Promise.resolve()
        })
        step(100)
        return document.getElementById("box")!.style.transform
    }

    test("rotates the box at the size it's shown at: the rotation goes before the projection's scale", async () => {
        const transform = await midway({ rotate: 45 })
        expect(transform).toMatch(/^translate\(-50px, 0px\) rotate\(45deg\) scale\(0\.666\d*, 1\)$/)
    })

    test("its own translate is in page pixels, not scaled by the projection", async () => {
        const transform = await midway({ x: 10 })
        expect(transform).toMatch(/^translate\(-50px, 0px\) translateX\(10px\) scale\(0\.666\d*, 1\)$/)
    })
})

describe("border radius in a shared layout animation, as in Motion 15", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
            function (this: HTMLElement) {
                const b = this.id === "b"
                return {
                    x: 0,
                    y: 0,
                    left: 0,
                    top: 0,
                    width: b ? 200 : 100,
                    height: b ? 300 : 100,
                    right: b ? 200 : 100,
                    bottom: b ? 300 : 100,
                    toJSON() {},
                } as DOMRect
            }
        )
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
        vi.restoreAllMocks()
        document.body.innerHTML = ""
    })

    let swap: VoidFunction

    function Shared({ a, b }: { a: any; b: any }) {
        const [second, setSecond] = useState(false)
        swap = () => setSecond(true)
        const transition = { duration: 1, ease: () => 0.5 }
        return second ? (
            <motion.div key="b" id="b" layoutId="box" transition={transition} style={b} />
        ) : (
            <motion.div key="a" id="a" layoutId="box" transition={transition} style={a} />
        )
    }

    const midway = async (a: any, b: any) => {
        render(<Shared a={a} b={b} />)
        await frames(2)
        await act(async () => swap())
        await act(async () => {
            await Promise.resolve()
            await Promise.resolve()
        })
        step(100)
        return document.getElementById("b")!.style
    }

    test("a radius only one element has is mixed from 0", async () => {
        // 10px of a 150 x 200 box, half way from 0 to 20px
        expect((await midway({}, { borderRadius: 20 })).borderTopLeftRadius).toBe(
            "6.666666666666667% 5%"
        )
    })

    test("a percentage radius is mixed from 0", async () => {
        expect(
            (await midway({}, { borderRadius: "20%" })).borderTopLeftRadius
        ).toBe("10%")
    })

    test("rotate and skew are mixed from the element taken over", async () => {
        const { transform } = await midway(
            { rotate: 10, skewX: 20 },
            { rotateZ: 80, skewY: 10 }
        )
        expect(transform).toContain("rotate(5deg)")
        expect(transform).toContain("rotateZ(40deg)")
        expect(transform).toContain("skewX(10deg)")
        expect(transform).toContain("skewY(5deg)")
    })
})
