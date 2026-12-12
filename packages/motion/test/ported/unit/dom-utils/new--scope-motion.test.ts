import {
    addToScope,
    delay,
    frame,
    getViewAnimationLayerInfo,
    getViewAnimations,
    scopeMotion,
    toMediaQuery,
} from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

describe("toMediaQuery", () => {
    test("width comparisons, px by default", () => {
        expect(toMediaQuery(">=800")).toBe("(width >= 800px)")
        expect(toMediaQuery("<1200px")).toBe("(width < 1200px)")
        expect(toMediaQuery("> 40em")).toBe("(width > 40em)")
        expect(toMediaQuery("<= 10")).toBe("(width <= 10px)")
    })

    test("keywords, negation and combinations", () => {
        expect(toMediaQuery("reducedMotion")).toBe(
            "(prefers-reduced-motion: reduce)"
        )
        expect(toMediaQuery("motion")).toBe(
            "(prefers-reduced-motion: no-preference)"
        )
        expect(toMediaQuery("dark")).toBe("(prefers-color-scheme: dark)")
        expect(toMediaQuery("portrait")).toBe("(orientation: portrait)")
        expect(toMediaQuery("!touch")).toBe("(not (pointer: coarse))")
        expect(toMediaQuery(">=800 <1200 !touch")).toBe(
            "(width >= 800px) and (width < 1200px) and (not (pointer: coarse))"
        )
    })

    test("media queries pass through", () => {
        expect(toMediaQuery("(min-width: 10px)")).toBe("(min-width: 10px)")
    })

    test("unknown tokens throw in development", () => {
        expect(() => toMediaQuery("wide")).toThrow()
    })
})

describe("getViewAnimationLayerInfo", () => {
    test("parses view transition pseudo-elements", () => {
        expect(
            getViewAnimationLayerInfo("::view-transition-group(card)")
        ).toEqual({ layer: "card", type: "group" })
        expect(
            getViewAnimationLayerInfo("::view-transition-image-pair(root)")
        ).toEqual({ layer: "root", type: "image-pair" })
        expect(getViewAnimationLayerInfo("::view-transition-old(a)")).toEqual({
            layer: "a",
            type: "old",
        })
        expect(getViewAnimationLayerInfo("::view-transition-new(a)")).toEqual({
            layer: "a",
            type: "new",
        })
    })

    test("returns null for anything else", () => {
        expect(getViewAnimationLayerInfo("::before")).toBe(null)
        expect(getViewAnimationLayerInfo("")).toBe(null)
    })

    test("getViewAnimations() is empty without a view transition", () => {
        if (!document.getAnimations) {
            ;(document as any).getAnimations = () => []
        }
        expect(getViewAnimations()).toEqual([])
    })
})

describe("scopeMotion", () => {
    test("runs setup synchronously with a destructurable scope", () => {
        let inner: any
        const scope = scopeMotion(({ run, bind, ignore, media }) => {
            inner = { run, bind, ignore, media }
        })
        expect(inner.media).toEqual({})
        expect(inner.run(() => 1)).toBe(1)
        expect(inner.bind((a: number) => a * 2)(2)).toBe(4)
        expect(inner.ignore(() => 3)).toBe(3)
        expect(scope.state).toBe("active")
    })

    test("addToScope cleanups run once on stop", () => {
        const cleanup = vi.fn()
        const scope = scopeMotion(() => {
            addToScope(cleanup)
        })
        scope.stop()
        scope.stop()
        expect(cleanup).toBeCalledTimes(1)
    })

    test("ignore() keeps work out of every scope", () => {
        const cleanup = vi.fn()
        const outer = scopeMotion(() => {
            scopeMotion(({ ignore }) => {
                ignore(() => addToScope(cleanup))
            })
        })
        outer.cancel()
        expect(cleanup).not.toBeCalled()
    })

    test("delay() in setup is cancelled by stop()", async () => {
        const callback = vi.fn()
        const scope = scopeMotion(() => {
            delay(callback, 0.05)
        })
        scope.stop()
        await new Promise((resolve) => setTimeout(resolve, 100))
        await nextFrame()
        expect(callback).not.toBeCalled()
    })

    test("work started in a delay() callback is collected", async () => {
        const cleanup = vi.fn()
        const scope = scopeMotion(() => {
            delay(() => addToScope(cleanup), 0)
        })
        await nextFrame()
        await nextFrame()
        scope.stop()
        expect(cleanup).toBeCalledTimes(1)
    })

    test("timers are not collected unless bound", async () => {
        const unbound = vi.fn()
        const bound = vi.fn()
        let scope: any
        await new Promise<void>((resolve) => {
            scope = scopeMotion(({ bind }) => {
                setTimeout(() => {
                    addToScope(unbound)
                    bind(() => addToScope(bound))()
                    resolve()
                })
            })
        })
        scope.stop()
        expect(unbound).not.toBeCalled()
        expect(bound).toBeCalledTimes(1)
    })

    test("stop() after cancel() keeps the cancelled state", () => {
        const scope = scopeMotion()
        scope.cancel()
        scope.stop()
        expect(scope.state).toBe("cancelled")
    })

    test("refresh() reruns setup and its cleanup", () => {
        const cleanup = vi.fn()
        const setup = vi.fn(() => cleanup)
        const scope = scopeMotion(setup)
        scope.refresh()
        expect(cleanup).toBeCalledTimes(1)
        expect(setup).toBeCalledTimes(2)
        expect(scope.state).toBe("active")
    })

    test("without window.matchMedia, setup runs once", () => {
        const matchMedia = window.matchMedia
        ;(window as any).matchMedia = undefined
        const setup = vi.fn()
        scopeMotion(setup, { matchMedia: ">=800" })
        expect(setup).toBeCalledTimes(1)
        ;(window as any).matchMedia = matchMedia
    })
})
