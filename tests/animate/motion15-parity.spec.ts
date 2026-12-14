import { expect, Page, test } from "@playwright/test"

/**
 * animate() on WAAPI and the compositor behaves as in Motion 15.
 */
const run = <T>(page: Page, fn: () => Promise<T>) => page.evaluate(fn)

test.describe("animate() as in Motion 15", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("animate/motion15-parity.html")
        await page.waitForFunction(() => (window as any).ready)
    })

    test("3+ keyframes on the compositor: linear timing, each keyframe eased out", async ({
        page,
    }) => {
        const result = await run(page, async () => {
            const { animate } = (window as any).Motion
            const { box, nextFrame } = window as any
            const element = box()
            const animation = animate(element, { x: [0, 100, 0] }, { duration: 1 })
            await nextFrame()
            const [waapi] = element.getAnimations()
            const timing = waapi.effect.getTiming().easing
            const eases = waapi.effect
                .getKeyframes()
                .slice(0, -1)
                .map((k: any) => k.easing)
            animation.pause()
            animation.time = 0.25
            await nextFrame()
            await nextFrame()
            const x = new DOMMatrix(getComputedStyle(element).transform).m41
            return { timing, eases, x }
        })
        expect(result.timing).toBe("linear")
        expect(result.eases).toEqual(["ease-out", "ease-out"])
        expect(result.x).toBeCloseTo(68.46, 0)
    })

    test("3+ keyframes of opacity: ease-out timing", async ({ page }) => {
        const timing = await run(page, async () => {
            const { animate } = (window as any).Motion
            const { box, nextFrame } = window as any
            const element = box()
            animate(element, { opacity: [0, 1, 0.5] }, { duration: 1 })
            await nextFrame()
            return element.getAnimations()[0].effect.getTiming().easing
        })
        expect(timing).toBe("ease-out")
    })

    for (const [name, keyframes] of [
        ["x", { x: 100 }],
        ["opacity", { opacity: 0 }],
        ["width", { width: 300 }],
    ] as const) {
        test(`${name}: time counts from the end of the delay`, async ({ page }) => {
            const result = await page.evaluate(async (keyframes) => {
                const { animate } = (window as any).Motion
                const { box, nextFrame } = window as any
                const options = { duration: 1, delay: 0.5, ease: "linear" }
                const playing = animate(box(), keyframes, options)
                await new Promise((resolve) => setTimeout(resolve, 250))
                const during = playing.time
                playing.stop()
                const paused = animate(box(), keyframes, options)
                paused.pause()
                paused.time = 0.75
                await nextFrame()
                await nextFrame()
                const seeked = paused.time
                paused.time = 2
                await nextFrame()
                await nextFrame()
                return { during, seeked, end: paused.time, state: paused.state }
            }, keyframes)
            expect(result.during).toBe(0)
            expect(result.seeked).toBeCloseTo(0.25)
            expect(result.end).toBeCloseTo(1.5)
            expect(result.state).toBe("paused")
        })

        test(`${name}: stop() and interruption leave the animation idle`, async ({
            page,
        }) => {
            const states = await page.evaluate(async (keyframes) => {
                const { animate } = (window as any).Motion
                const { box, nextFrame } = window as any
                const a = animate(box(), keyframes, { duration: 1 })
                await nextFrame()
                await nextFrame()
                a.stop()
                const element = box()
                const b = animate(element, keyframes, { duration: 1 })
                await nextFrame()
                await nextFrame()
                const c = animate(element, keyframes, { duration: 1 })
                await nextFrame()
                const result = [a.state, b.state, c.state]
                c.stop()
                return result
            }, keyframes)
            expect(states).toEqual(["idle", "idle", "running"])
        })
    }

    test("cancel() on x leaves no transform", async ({ page }) => {
        const transforms = await run(page, async () => {
            const { animate } = (window as any).Motion
            const { box, nextFrame } = window as any
            const out: string[] = []
            for (const keyframes of [{ x: 100 }, { x: 100, scale: 2 }]) {
                const element = box()
                const animation = animate(element, keyframes, { duration: 1 })
                await new Promise((resolve) => setTimeout(resolve, 100))
                animation.cancel()
                await nextFrame()
                await nextFrame()
                out.push(element.style.transform)
            }
            return out
        })
        expect(transforms).toEqual(["none", "none"])
    })
})
