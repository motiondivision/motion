/**
 * Motion+ contract: undocumented helpers (S50 part B) and pure utilities.
 * Acceptance tests #3 to #19.
 */
import {
    applyGeneratorOptions,
    clamp,
    easingDefinitionToFunction,
    getValueTransition,
    getViewAnimationLayerInfo,
    getViewAnimations,
    interpolate,
    invariant,
    isHTMLElement,
    mapEasingToNativeEasing,
    mixNumber,
    noop,
    secondsToMilliseconds,
    spring,
    stagger,
    SubscriptionManager,
    transformProps,
    warning,
    warnOnce,
    wrap,
    anticipate,
    backIn,
    backInOut,
    backOut,
    circIn,
    circInOut,
    circOut,
} from "motion"
import { easeOut, mix, pipe, resolveTransition } from "motion/react"
import { supportsFlags } from "motion"

afterEach(() => {
    vi.restoreAllMocks()
})

describe("invariant, warning, warnOnce", () => {
    test("#3 invariant throws with the message, passes on true", () => {
        expect(() =>
            invariant(false, "useTicker must be used within a Ticker component")
        ).toThrowError(/useTicker must be used within a Ticker component/)
        expect(() => invariant(true, "x")).not.toThrow()
    })

    test("#4 warnOnce warns once, with one string argument", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        warnOnce(false, "Gallery: needs aria-label")
        warnOnce(false, "Gallery: needs aria-label")
        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn.mock.calls[0]).toHaveLength(1)
        expect(warn.mock.calls[0][0]).toEqual(
            expect.stringContaining("aria-label")
        )
        warnOnce(true, "y")
        expect(warn).toHaveBeenCalledTimes(1)
    })

    test("#5 warning warns on every call", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        warning(false, "curtains: x")
        warning(false, "curtains: x")
        expect(warn).toHaveBeenCalledTimes(2)
        for (const call of warn.mock.calls) {
            expect(call).toHaveLength(1)
            expect(call[0]).toEqual(expect.stringContaining("curtains: x"))
        }
        warning(true, "curtains: y")
        expect(warn).toHaveBeenCalledTimes(2)
    })
})

describe("small helpers", () => {
    test("#6 noop, secondsToMilliseconds, mixNumber", () => {
        expect(noop()).toBeUndefined()
        expect(secondsToMilliseconds(0.3)).toBe(300)
        expect(mixNumber(10, 20, 0.5)).toBe(15)
        expect(mixNumber(0, 10, 2)).toBe(20)
    })

    test("#7 isHTMLElement", () => {
        expect(isHTMLElement(document.createElement("div"))).toBe(true)
        expect(
            isHTMLElement(
                document.createElementNS("http://www.w3.org/2000/svg", "svg")
            )
        ).toBe(false)
        expect(isHTMLElement(null)).toBe(false)
        expect(isHTMLElement(document.createTextNode("a"))).toBe(false)
        expect(isHTMLElement(window)).toBe(false)
        expect(isHTMLElement({})).toBe(false)
        const list = [
            document.createElement("a"),
            document.createElementNS("http://www.w3.org/2000/svg", "g"),
        ].filter(isHTMLElement)
        expect(list).toHaveLength(1)
    })

    test("#9 SubscriptionManager add, notify, unsubscribe, clear", () => {
        const s = new SubscriptionManager<(a: number, b: number) => void>()
        const f = vi.fn()
        const off = s.add(f)
        s.notify(1, 2)
        expect(f).toHaveBeenCalledTimes(1)
        expect(f.mock.calls[0].slice(0, 2)).toEqual([1, 2])
        off()
        s.notify(3, 4)
        expect(f).toHaveBeenCalledTimes(1)

        const g = vi.fn()
        const h = vi.fn()
        s.add(g)
        s.add(h)
        s.clear()
        s.notify(5, 6)
        expect(g).not.toHaveBeenCalled()
        expect(h).not.toHaveBeenCalled()
    })

    test("SubscriptionManager: unsubscribing during notify keeps iterating (§51)", () => {
        const s = new SubscriptionManager<() => void>()
        const order: string[] = []
        let offA = () => {}
        offA = s.add(() => {
            order.push("a")
            offA()
        })
        s.add(() => order.push("b"))
        s.notify()
        expect(order).toEqual(["a", "b"])
        s.notify()
        expect(order).toEqual(["a", "b", "b"])
    })

    test("#10 transformProps", () => {
        for (const key of [
            "x",
            "y",
            "z",
            "translateX",
            "translateY",
            "translateZ",
            "scale",
            "scaleX",
            "scaleY",
            "rotate",
            "rotateX",
            "rotateY",
            "rotateZ",
            "skew",
            "skewX",
            "skewY",
            "transformPerspective",
        ]) {
            expect([key, transformProps.has(key)]).toEqual([key, true])
        }
        for (const key of ["opacity", "backgroundColor", "--hue", "width"]) {
            expect([key, transformProps.has(key)]).toEqual([key, false])
        }
    })

    test("#11 interpolate numbers and complex strings", () => {
        expect(interpolate([-1, 0, 1], [0, 1, 0])(0.5)).toBe(0.5)
        expect(interpolate([-1, 0, 1], [0, 1, 0])(2)).toBe(0)
        expect(
            interpolate(
                [-1, 0, 1],
                ["inset(10px)", "inset(0px)", "inset(10px)"]
            )(-0.5)
        ).toBe("inset(5px)")
    })

    test("#12 stagger", () => {
        expect(stagger(0.05)(0, 10)).toBe(0)
        expect(stagger(0.05)(3, 10)).toBeCloseTo(0.15)
    })

    test("§29 clamp and wrap argument order, wrap with min > max", () => {
        expect(clamp(0, 10, 15)).toBe(10)
        expect(clamp(0, 10, -5)).toBe(0)
        expect(wrap(0, 10, 12)).toBe(2)
        expect(wrap(0, 10, -2)).toBe(8)
        // Right-to-left layouts call wrap with min > max
        const v = wrap(10, 0, 3)
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(10)
        expect(wrap(10, 0, 3 + 10)).toBeCloseTo(v)
    })

    test("§30 mix and pipe", () => {
        expect(mix(0, 10, 0.5)).toBe(5)
        const a = vi.fn()
        const b = vi.fn()
        pipe(a, b)()
        expect(a).toHaveBeenCalled()
        expect(b).toHaveBeenCalled()
    })

    test("§22 easing exports map 0 to 0 and 1 to 1", () => {
        for (const ease of [
            anticipate,
            backIn,
            backInOut,
            backOut,
            circIn,
            circInOut,
            circOut,
            easeOut,
        ]) {
            expect(ease(0)).toBeCloseTo(0)
            expect(ease(1)).toBeCloseTo(1)
        }
    })
})

describe("spring generator", () => {
    test("#13 unknown keys, random access, velocity", () => {
        const g = spring({
            keyframes: [0, 1],
            restDelta: 0.001,
            restSpeed: 0.01,
            type: "spring",
            delay: 2,
        } as any)
        expect(g.next(0).value).toBe(0)
        let t = 0
        while (!g.next(t).done && t < 20000) t += 16
        expect(t).toBeLessThan(20000)
        expect(typeof (g as any).velocity(16)).toBe("number")
    })

    test("§35 samples in any order give the same values", () => {
        const g = spring({ keyframes: [0, 100], stiffness: 200, damping: 20 })
        const late = g.next(300).value
        const early = g.next(50).value
        expect(g.next(300).value).toBe(late)
        expect(g.next(50).value).toBe(early)
    })

    test("§37 retarget, when present, restarts from the new keyframes", () => {
        const g = spring({ keyframes: [0, 100], stiffness: 200, damping: 20 })
        if (!(g as any).retarget) return
        ;(g as any).retarget([50, 0], 0)
        expect(g.next(0).value).toBeCloseTo(50)
        let t = 0
        while (!g.next(t).done && t < 20000) t += 16
        expect(g.next(t).value).toBeCloseTo(0)
    })
})

describe("transitions", () => {
    test("#14 getValueTransition", () => {
        const open = getValueTransition(
            { duration: 1, open: { inherit: true, ease: "linear" } } as any,
            "open"
        ) as any
        expect(open.duration).toBe(1)
        expect(open.ease).toBe("linear")
        expect(
            (getValueTransition({ duration: 1 }, "layout") as any).duration
        ).toBe(1)
        expect(
            (
                getValueTransition(
                    { default: { duration: 2 } } as any,
                    "x"
                ) as any
            ).duration
        ).toBe(2)
        expect(getValueTransition(undefined, "")).toBeUndefined()
        expect((getValueTransition({ duration: 3 }, "") as any).duration).toBe(
            3
        )
    })

    test("#15 resolveTransition", () => {
        const a = resolveTransition({ inherit: true, ease: "easeIn" } as any, {
            duration: 20,
            ease: "linear",
        }) as any
        expect(a.duration).toBe(20)
        expect(a.ease).toBe("easeIn")
        expect(
            (resolveTransition({ duration: 0.2 }, { duration: 20 }) as any)
                .duration
        ).toBe(0.2)
        const c = resolveTransition(undefined, { duration: 20 }) as any
        expect(c === undefined || c.duration === 20).toBe(true)
    })

    test("#16 easingDefinitionToFunction", () => {
        expect(easingDefinitionToFunction("easeInOut")(0.5)).toBeCloseTo(0.5)
        expect(easingDefinitionToFunction([0, 0, 1, 1])(0.3)).toBeCloseTo(0.3)
        const f = (t: number) => t
        expect(easingDefinitionToFunction(f)).toBe(f)
    })

    // Browsers with linear() support (jsdom has no WAAPI to probe)
    beforeEach(() => {
        supportsFlags.linearEasing = true
    })
    afterEach(() => {
        delete supportsFlags.linearEasing
    })

    test("#17 mapEasingToNativeEasing", () => {
        expect(
            (mapEasingToNativeEasing([0.4, 0, 0.1, 1], 300) as string).replace(
                /\s/g,
                ""
            )
        ).toBe("cubic-bezier(0.4,0,0.1,1)")
        expect(
            mapEasingToNativeEasing((t: number) => t * t, 300) as string
        ).toMatch(/^linear\(/)
    })

    test("#18 applyGeneratorOptions", () => {
        const a = applyGeneratorOptions({
            type: spring,
            duration: 300,
            bounce: 0.2,
        } as any) as any
        expect(a.duration).toBeGreaterThan(0)
        expect(a.ease).toMatch(/^linear\(/)
        const b = applyGeneratorOptions({
            duration: 300,
            ease: "easeOut",
        } as any) as any
        expect(b.duration).toBe(300)
    })

    test("#19 view animation helpers", () => {
        expect(
            getViewAnimationLayerInfo("::view-transition-group(card)")
        ).toEqual({ layer: "card", type: "group" })
        expect(
            getViewAnimationLayerInfo("::view-transition-image-pair(card)")
        ).toEqual({ layer: "card", type: "image-pair" })
        expect(getViewAnimationLayerInfo("::view-transition-old(a)")).toEqual({
            layer: "a",
            type: "old",
        })
        expect(getViewAnimationLayerInfo("::view-transition-new(a)")).toEqual({
            layer: "a",
            type: "new",
        })
        expect(getViewAnimationLayerInfo("::before")).toBeNull()
        expect(getViewAnimations()).toEqual([])
    })
})
