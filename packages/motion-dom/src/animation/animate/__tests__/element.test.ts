import { styleEffect } from "../../../effects/style"
import { svgEffect } from "../../../effects/svg"
import { frame } from "../../../frameloop"
import { HTMLVisualElement } from "../../../render/html/HTMLVisualElement"
import { motionValue } from "../../../value"
import { arc } from "../../utils/arc"
import { supportTimelines } from "../attach-timeline"
import { adoptElement, animateElement } from "../element"

/**
 * The code that attaches a timeline loads this, as a Timeline does.
 */
supportTimelines()

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.postRender(() => resolve())
    })
}

function createVisualElement() {
    return new HTMLVisualElement({
        props: {},
        presenceContext: null,
        visualState: {
            latestValues: {},
            renderState: {
                transform: {},
                transformOrigin: {},
                style: {},
                vars: {},
            },
        },
    })
}

describe("animateElement", () => {
    it("holds its value against another write while paused", async () => {
        const element = document.createElement("div")
        const onUpdate = jest.fn()

        const [animation] = animateElement(
            element,
            { width: [0, 100] },
            { duration: 10, ease: "linear", onUpdate }
        )
        await nextFrame()
        await nextFrame()

        animation.pause()
        await nextFrame()
        const calls = onUpdate.mock.calls.length
        const held = styleEffect.get(element, "width")!.get()

        styleEffect.get(element, "width")!.set(500)
        await nextFrame()
        await nextFrame()

        expect(onUpdate.mock.calls.length).toBe(calls + 2)
        expect(styleEffect.get(element, "width")!.get()).toBe(held)
        expect(element.style.width).toBe(held + "px")
        animation.stop()
    })

    it("reads the initial value from the DOM before the first frame", async () => {
        const element = document.createElement("div")
        element.style.opacity = "0"

        const [animation] = animateElement(
            element,
            { opacity: 1 },
            { duration: 10, ease: "linear" }
        )

        // Reads are batched into frame.read, so nothing is read synchronously
        expect(styleEffect.get(element, "opacity")!.get()).toBe(undefined)

        await nextFrame()
        await nextFrame()

        const opacity = parseFloat(element.style.opacity)
        expect(opacity).toBeGreaterThanOrEqual(0)
        expect(opacity).toBeLessThan(0.1)

        animation.stop()
    })

    it("animates from a supplied first keyframe without reading the DOM", async () => {
        const element = document.createElement("div")
        const read = jest.spyOn(window, "getComputedStyle")

        const [animation] = animateElement(
            element,
            { opacity: [0.5, 1] },
            { duration: 0.05 }
        )

        await animation.finished
        await nextFrame()

        expect(read).not.toHaveBeenCalled()
        expect(element.style.opacity).toBe("1")

        read.mockRestore()
    })

    it("renders transforms, styles and CSS variables via styleEffect", async () => {
        const element = document.createElement("div")
        element.style.width = "10px"

        const animations = animateElement(
            element,
            { x: 100, rotate: 45, width: "50px", "--progress": 1 },
            { duration: 0.05 }
        )

        await Promise.all(animations.map((animation) => animation.finished))
        await nextFrame()

        expect(element.style.transform).toBe("translateX(100px) rotate(45deg)")
        expect(element.style.width).toBe("50px")
        expect(element.style.getPropertyValue("--progress")).toBe("1")
        expect(styleEffect.get(element, "x")!.get()).toBe(100)
        expect(styleEffect.get(element, "width")!.get()).toBe("50px")
    })

    it("animates a value already bound with styleEffect() rather than creating a second one", async () => {
        const element = document.createElement("div")
        const x = motionValue(0)
        styleEffect(element, { x })

        const [animation] = animateElement(
            element,
            { x: 100 },
            { duration: 0.05 }
        )

        expect(styleEffect.get(element, "x")).toBe(x)
        expect(x.isAnimating()).toBe(true)

        await animation.finished
        await nextFrame()

        expect(x.get()).toBe(100)
        expect(element.style.transform).toBe("translateX(100px)")
    })

    it("shares one transform render between styleEffect() and animate()", async () => {
        const element = document.createElement("div")
        const y = motionValue(50)
        styleEffect(element, { y })

        const [animation] = animateElement(
            element,
            { x: [0, 100] },
            { duration: 0.05 }
        )

        await animation.finished
        await nextFrame()

        // A second state would have written transform twice, the last
        // one winning with only its own keys
        expect(element.style.transform).toBe(
            "translateX(100px) translateY(50px)"
        )

        y.set(20)
        await nextFrame()
        expect(element.style.transform).toBe(
            "translateX(100px) translateY(20px)"
        )
    })

    it("owns the motion values so WAAPI can be used", () => {
        const element = document.createElement("div")

        animateElement(element, { opacity: 1 }, { duration: 0.05 })

        const value = styleEffect.get(element, "opacity")!
        expect(value.owner!.current).toBe(element)
        expect(value.owner!.getProps()).toEqual({})
    })

    it("skips values already at their target", async () => {
        const element = document.createElement("div")
        styleEffect(element, { opacity: motionValue(1) })

        const animations = animateElement(
            element,
            { opacity: 1 },
            { duration: 0.05 }
        )

        expect(animations.length).toBe(0)
    })

    it("applies transitionEnd when the animations finish", async () => {
        const element = document.createElement("div")

        const [animation] = animateElement(
            element,
            { opacity: [1, 0], transitionEnd: { display: "none" } },
            { duration: 0.05 }
        )

        await animation.finished
        await nextFrame()
        await nextFrame()

        expect(element.style.opacity).toBe("0")
        expect(element.style.display).toBe("none")
    })

    it("converts units by measuring the element", async () => {
        const element = document.createElement("div")
        element.style.width = "50px"
        document.body.appendChild(element)

        /**
         * JSDOM doesn't lay out, so the resolver's computed-style reads
         * return whatever inline value is set. Make the measurement of
         * the % target report 100px so the animation runs 50px -> 100px.
         */
        const style = window.getComputedStyle
        jest.spyOn(window, "getComputedStyle").mockImplementation(
            (target: Element) => {
                const computed = style(target)
                return new Proxy(computed, {
                    get: (obj, key) =>
                        key === "width" && element.style.width === "100%"
                            ? "100px"
                            : (obj as any)[key],
                })
            }
        )

        const [animation] = animateElement(
            element,
            { width: "100%" },
            { duration: 10, ease: "linear" }
        )

        await nextFrame()
        await nextFrame()

        // The target is measured in px and animated as a number
        const width = styleEffect.get(element, "width")!.get()
        expect(typeof width).toBe("number")
        expect(width).toBeGreaterThanOrEqual(50)
        expect(width).toBeLessThan(51)
        expect(element.style.width.endsWith("px")).toBe(true)

        animation.stop()
        jest.restoreAllMocks()
        element.remove()
    })

    it("hands its values to a VisualElement that takes over the element", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        const [animation] = animateElement(
            element,
            { x: [0, 100], opacity: [1, 0.5] },
            { duration: 10, ease: "linear" }
        )
        const state = styleEffect.state(element)!
        const x = styleEffect.get(element, "x")!
        expect(state.values.get("x")).toBe(x)

        // As animateLayout() does when it first meets the element
        const visualElement = createVisualElement()
        adoptElement(element, visualElement)
        visualElement.mount(element)

        // The same values now live on the VisualElement...
        expect(visualElement.getValue("x")).toBe(x)
        expect(visualElement.getValue("opacity")).toBeDefined()
        // ...not the style effect's derived transform
        expect(visualElement.getValue("transform")).toBeUndefined()
        // ...and the node that held them is empty
        expect(state.values.size).toBe(0)
        expect(state.latestValues).toEqual({})
        expect(state.shared).toBeUndefined()
        // The effect now addresses the VisualElement, as the element's node
        expect(styleEffect.state(element)).toBe(visualElement)
        expect(styleEffect.get(element, "x")).toBe(x)

        // The VisualElement renders them from here
        x.jump(40)
        await nextFrame()
        expect(visualElement.latestValues.x).toBe(40)
        expect(element.style.transform).toBe("translateX(40px)")

        animation.stop()
        visualElement.unmount()
        element.remove()
    })

    it("hands over values bound directly with styleEffect() too", () => {
        const element = document.createElement("div")
        const rotate = motionValue(10)
        styleEffect(element, { rotate })

        const visualElement = createVisualElement()
        adoptElement(element, visualElement)

        expect(visualElement.getValue("rotate")).toBe(rotate)
        expect(styleEffect.state(element)).toBe(visualElement)
    })

    it("is a no-op for elements with nothing bound", () => {
        const element = document.createElement("div")
        const visualElement = createVisualElement()

        expect(() => adoptElement(element, visualElement)).not.toThrow()
        expect(visualElement.values.size).toBe(0)
    })

    describe("with transition.path", () => {
        /**
         * Frozen at t=0.5 of a 0 -> 400 horizontal chord. arc({ strength: 1 })
         * puts the control point 400px off the chord, so the curve passes
         * 200px off it at the midpoint. A straight-line animation would
         * leave y at 0.
         */
        const frozen = { duration: 10, ease: () => 0.5 }

        it("moves x and y along the arc", async () => {
            const element = document.createElement("div")
            const keyframes = { x: 400, y: 0 }

            const animations = animateElement(element, keyframes, {
                ...frozen,
                path: arc({ strength: 1 }),
            })

            await nextFrame()
            await nextFrame()

            expect(styleEffect.get(element, "x")!.get()).toBeCloseTo(200)
            expect(styleEffect.get(element, "y")!.get()).toBeCloseTo(200)
            expect(element.style.transform).toBe(
                "translateX(200px) translateY(200px)"
            )
            // The caller's keyframes are left as they were
            expect(keyframes).toEqual({ x: 400, y: 0 })

            animations.forEach((animation) => animation.stop())
        })

        it("rotates the element along the arc", async () => {
            const element = document.createElement("div")

            const animations = animateElement(
                element,
                { x: 400, y: 0 },
                { duration: 10, ease: () => 0.25, path: arc({ rotate: true }) }
            )

            await nextFrame()
            await nextFrame()

            expect(element.style.transform).toMatch(/rotate\(-?[1-9]/)

            animations.forEach((animation) => animation.stop())
        })

        it("lands on the target", async () => {
            const element = document.createElement("div")

            const animations = animateElement(
                element,
                { x: 400, y: 100 },
                { duration: 0.05, path: arc({ rotate: true }) }
            )

            await Promise.all(animations.map((animation) => animation.finished))
            await nextFrame()

            expect(element.style.transform).toBe(
                "translateX(400px) translateY(100px)"
            )
        })

        it("rotates SVG elements without touching their stroke", async () => {
            const rect = document.createElementNS(
                "http://www.w3.org/2000/svg",
                "rect"
            ) as SVGElement
            rect.setAttribute("stroke-dasharray", "4 2")

            const animations = animateElement(
                rect,
                { x: 400, y: 0 },
                { duration: 10, ease: () => 0.25, path: arc({ rotate: true }) }
            )

            await nextFrame()
            await nextFrame()

            expect(rect.style.transform).toMatch(/rotate\(-?[1-9]/)
            expect(rect.getAttribute("stroke-dasharray")).toBe("4 2")
            expect(rect.hasAttribute("pathLength")).toBe(false)

            animations.forEach((animation) => animation.stop())
        })

        it("moves a VisualElement's x and y along the arc", async () => {
            const element = document.createElement("div")
            const visualElement = createVisualElement()
            visualElement.mount(element)

            const animations = animateElement(
                element,
                { x: 400, y: 0 },
                { ...frozen, path: arc({ strength: 1 }) },
                visualElement
            )

            await nextFrame()
            await nextFrame()

            expect(visualElement.getValue("x")!.get()).toBeCloseTo(200)
            expect(visualElement.getValue("y")!.get()).toBeCloseTo(200)

            animations.forEach((animation) => animation.stop())
            visualElement.unmount()
        })
    })

    describe("on SVG elements", () => {
        const svg = (tag: string) =>
            document.createElementNS("http://www.w3.org/2000/svg", tag)

        it("draws paths with pathLength", async () => {
            const path = svg("path")

            const [animation] = animateElement(
                path,
                { pathLength: [0, 1] },
                { duration: 0.05 }
            )

            await animation.finished
            await nextFrame()

            expect(path.getAttribute("pathLength")).toBe("1")
            expect(path.getAttribute("stroke-dasharray")).toBe("1 0")
            expect(svgEffect.get(path, "pathLength")!.get()).toBe(1)
            expect(styleEffect.get(path, "pathLength")).toBeUndefined()
        })

        it("reads attribute origins and writes attr* values as attributes", async () => {
            const rect = svg("rect")
            rect.setAttribute("x", "10")

            const [animation] = animateElement(
                rect,
                { attrX: 50 },
                { duration: 10, ease: "linear" }
            )

            await nextFrame()
            await nextFrame()

            const x = svgEffect.get(rect, "attrX")!.get()
            expect(x).toBeGreaterThanOrEqual(10)
            expect(x).toBeLessThan(11)
            expect(parseFloat(rect.getAttribute("x")!)).toBeGreaterThanOrEqual(
                10
            )

            animation.stop()
        })

        it("writes attributes on an element styleEffect() reached first", async () => {
            const rect = svg("rect")
            rect.setAttribute("x", "50")
            styleEffect(rect, { rotate: motionValue(45) })

            const [animation] = animateElement(
                rect,
                { attrX: 60, pathLength: 1, x: 20 },
                { duration: 0 }
            )
            await animation.finished
            await nextFrame()

            expect(rect.getAttribute("x")).toBe("60px")
            expect(rect.getAttribute("pathLength")).toBe("1")
            expect(rect.getAttribute("stroke-dasharray")).toBe("1 0")

            // They still share the element's transform
            styleEffect(rect, { scale: motionValue(2) })
            await nextFrame()
            expect(rect.style.transform).toBe(
                "translateX(20px) scale(2) rotate(45deg)"
            )
            expect(styleEffect.get(rect, "x")!.get()).toBe(20)
        })

        it("reads dash-cased attributes as origins", async () => {
            const circle = svg("circle")
            circle.setAttribute("stroke-width", "2")

            const [animation] = animateElement(
                circle,
                { strokeWidth: 10 },
                { duration: 10, ease: "linear" }
            )

            await nextFrame()
            await nextFrame()

            const strokeWidth = svgEffect.get(circle, "strokeWidth")!.get()
            expect(strokeWidth).toBeGreaterThanOrEqual(2)
            expect(strokeWidth).toBeLessThan(3)

            animation.stop()
        })

        it("reads CSS property origins from the attribute when computed style is empty", async () => {
            const circle = svg("circle")
            circle.setAttribute("opacity", "0.25")

            const [animation] = animateElement(
                circle,
                { opacity: 1 },
                { duration: 10, ease: "linear" }
            )

            await nextFrame()
            await nextFrame()

            const opacity = svgEffect.get(circle, "opacity")!.get()
            expect(opacity).toBeGreaterThanOrEqual(0.25)
            expect(opacity).toBeLessThan(0.3)

            animation.stop()
        })

        it("starts CSS properties from 0 when neither style nor attribute is set", async () => {
            const circle = svg("circle")

            const [animation] = animateElement(
                circle,
                { opacity: 1 },
                { duration: 10, ease: "linear" }
            )

            await nextFrame()
            await nextFrame()

            expect(svgEffect.get(circle, "opacity")!.get()).toBeLessThan(0.05)

            animation.stop()
        })

        it("writes CSS variables to style rather than as attributes", async () => {
            const path = svg("path")

            const [animation] = animateElement(
                path,
                { "--x": [0, 1] },
                { duration: 0.05 }
            )

            await animation.finished
            await nextFrame()

            expect(path.style.getPropertyValue("--x")).toBe("1")
            expect(path.hasAttribute("--x")).toBe(false)
        })

        it("reads CSS variable origins from style", async () => {
            const path = svg("path")
            path.style.setProperty("--x", "0")

            const [animation] = animateElement(
                path,
                { "--x": 1 },
                { duration: 10, ease: "linear" }
            )

            await nextFrame()
            await nextFrame()

            const x = svgEffect.get(path, "--x")!.get()
            expect(x).toBeGreaterThanOrEqual(0)
            expect(x).toBeLessThan(0.1)

            animation.stop()
        })
    })
})

describe("values of one call", () => {
    const timeline = () => {
        let seek: (progress: number) => void = () => {}
        return {
            seek: (progress: number) => seek(progress),
            observe: (animation: any) => {
                animation.pause()
                seek = (progress) =>
                    (animation.time = animation.iterationDuration * progress)
                return () => {}
            },
        }
    }

    test("follow a scroll timeline together, with a default easing made linear", async () => {
        const element = document.createElement("div")
        const [opacity] = animateElement(
            element,
            { opacity: [0, 1], width: ["0px", "100px"] },
            { duration: 1 }
        )
        const scroll = timeline()
        opacity.attachTimeline(scroll)

        scroll.seek(0.5)
        await nextFrame()

        expect(element.style.opacity).toBe("0.5")
        expect(element.style.width).toBe("50px")
    })

    test("keep a given easing on a scroll timeline", async () => {
        const element = document.createElement("div")
        const [opacity] = animateElement(
            element,
            { opacity: [0, 1], width: ["0px", "100px"] },
            { duration: 1, ease: "easeIn" }
        )
        const scroll = timeline()
        opacity.attachTimeline(scroll)

        scroll.seek(0.5)
        await nextFrame()

        expect(parseFloat(element.style.opacity)).toBeLessThan(0.5)
    })

    test("are controlled together through any of them", async () => {
        const element = document.createElement("div")
        const [opacity, width] = animateElement(
            element,
            { opacity: [0, 1], width: ["0px", "100px"] },
            { duration: 1, ease: "linear" }
        )

        opacity.pause()
        opacity.time = 0.25
        await nextFrame()

        expect(width.state).toBe("paused")
        expect(element.style.width).toBe("25px")
    })

    test("call each value's onPlay, onStop and onCancel", async () => {
        const element = document.createElement("div")
        const calls: string[] = []
        const log = (name: string) => ({
            onPlay: () => calls.push(name + " play"),
            onStop: () => calls.push(name + " stop"),
            onCancel: () => calls.push(name + " cancel"),
        })
        const [animation] = animateElement(
            element,
            { opacity: [0, 1], width: ["0px", "100px"] },
            { duration: 1, opacity: log("opacity"), width: log("width") }
        )
        await nextFrame()
        expect(calls).toEqual(["opacity play", "width play"])

        animation.pause()
        animation.play()
        expect(calls.slice(2)).toEqual(["opacity play", "width play"])

        animation.cancel()
        expect(calls.slice(4)).toEqual(["opacity cancel", "width cancel"])

        calls.length = 0
        const [, width] = animateElement(
            element,
            { opacity: [0, 1], width: ["0px", "100px"] },
            { duration: 1, opacity: log("opacity"), width: log("width") }
        )
        await nextFrame()
        animateElement(element, { opacity: 0.5 }, { duration: 1 })
        await nextFrame()
        expect(calls.slice(2)).toEqual(["opacity stop"])

        width.stop()
        expect(calls.slice(3)).toEqual(["width stop"])
    })
})

describe("a value that's read from the DOM at its target", () => {
    test("is still written to the element", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        const animations = animateElement(
            element,
            { originX: 0, opacity: 1 },
            { duration: 0.05 }
        )

        await Promise.all(animations.map((animation) => animation.finished))
        await nextFrame()

        expect(element.style.transformOrigin).toBe("0% 50% 0")
        expect(element.style.opacity).toBe("1")

        element.remove()
    })

    test("is written when it's set without an animation", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        animateElement(element, { originX: 0 }, { duration: 0 })

        await nextFrame()
        await nextFrame()

        expect(element.style.transformOrigin).toBe("0% 50% 0")

        element.remove()
    })
    it("keeps a transform while it animates through its defaults", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        /**
         * From a transform to none and back, the element would stop
         * being a containing block and start again, which changes layout.
         */
        const animation = animateElement(
            element,
            { x: [100, 0, 0, 100] },
            { duration: 0.3, times: [0, 1 / 3, 2 / 3, 1], ease: "linear" }
        )
        await new Promise((resolve) => setTimeout(resolve, 150))
        await nextFrame()
        expect(element.style.transform).not.toBe("none")
        expect(element.style.transform).not.toBe("")

        await Promise.all(animation)
        expect(element.style.transform).toBe("translateX(100px)")

        element.remove()
    })

    it("writes none once it ends holding its defaults", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        /**
         * The last frames don't change the value, so nothing writes
         * after the animation ends.
         */
        const animation = animateElement(
            element,
            { x: [100, 0, 0] },
            { duration: 0.3, times: [0, 0.5, 1], ease: "linear" }
        )
        await Promise.all(animation)
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("none")

        element.remove()
    })

    it("writes none once it's stopped at its defaults", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        const animation = animateElement(
            element,
            { x: [100, 0, 0, 100] },
            { duration: 0.6, times: [0, 1 / 3, 2 / 3, 1], ease: "linear" }
        )
        await new Promise((resolve) => setTimeout(resolve, 300))
        await nextFrame()
        expect(element.style.transform).toBe("translateX(0px)")
        animation.forEach((a) => a.stop())
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("none")

        element.remove()
    })

    it("writes none once it ends at its defaults", async () => {
        const element = document.createElement("div")
        document.body.appendChild(element)

        const animation = animateElement(
            element,
            { x: [100, 0] },
            { duration: 0.1, ease: "linear" }
        )
        await Promise.all(animation)
        await nextFrame()
        expect(element.style.transform).toBe("none")

        element.remove()
    })
})
