import { expect, Page, test } from "@playwright/test"

/**
 * Independent transforms with their own durations and easings compose
 * into one compact WAAPI animation, as in Motion 15: one timeline from the
 * first start to the last end, values that end early finish without a
 * rebuild, opacity in the same call shares the animation, and speed
 * changes retime it.
 */

declare global {
    interface Window {
        Motion: any
        nextFrames: (count?: number) => Promise<void>
        wait: (ms: number) => Promise<void>
        waitFrame: (ms: number) => Promise<void>
        readTransform: (element: Element) => {
            x: number
            y: number
            scale: number
            rotate: number
        }
        transformAnimations: (element: Element) => Animation[]
    }
}

async function load(page: Page) {
    await page.goto("animate/animate-independent-transforms.html")
    await page.waitForFunction(() => (window as any).ready)
}

test.describe("animate() mixed transform timing", () => {
    test.use({ viewport: { width: 500, height: 500 } })

    test.beforeEach(async ({ page }) => load(page))

    for (const split of [false, true]) {
        test(`composes one compact animation over the longest value${
            split ? " (separate calls)" : ""
        }`, async ({ page }) => {
            const result = await page.evaluate(async (split) => {
                const element = document.getElementById("a")!
                const { animate, cubicBezier, easeInOut } = window.Motion
                const x = { duration: 1, ease: "linear" }
                const scale = { duration: 0.7, ease: "easeInOut" }
                const rotate = { duration: 1.3, ease: [0.2, 0.8, 0.4, 1] }
                const done: Record<string, number> = {}
                const start = performance.now()
                const end = (key: string) => () =>
                    (done[key] = performance.now() - start)
                if (split) {
                    animate(element, { x: 100 }, x).then(end("x"))
                    animate(element, { scale: [1, 1.5] }, scale).then(
                        end("scale")
                    )
                    animate(element, { rotate: 90 }, rotate).then(
                        end("rotate")
                    )
                } else {
                    animate(
                        element,
                        { x: 100, scale: [1, 1.5], rotate: 90 },
                        { x, scale, rotate }
                    ).then(end("rotate"))
                }
                await window.nextFrames(2)
                const [animation] = window.transformAnimations(element)
                const keyframes = animation.effect!.getKeyframes().length
                const timing = animation.effect!.getComputedTiming()
                await window.waitFrame(400)
                const t = Number(animation.currentTime)
                const mid = window.readTransform(element)
                await window.wait(500)
                const sameAfterEnd =
                    window.transformAnimations(element)[0] === animation
                await window.wait(700)
                const bezier = cubicBezier(0.2, 0.8, 0.4, 1)
                const p = (d: number) => Math.min(1, t / d)
                return {
                    keyframes,
                    duration: timing.activeDuration,
                    mid,
                    expected: {
                        x: 100 * p(1000),
                        scale: 1 + 0.5 * easeInOut(p(700)),
                        rotate: 90 * bezier(p(1300)),
                    },
                    sameAfterEnd,
                    done,
                    final: window.readTransform(element),
                }
            }, split)

            expect(result.keyframes).toBeLessThanOrEqual(32)
            expect(Math.abs(Number(result.duration) - 1300)).toBeLessThan(2)
            expect(Math.abs(result.mid.x - result.expected.x)).toBeLessThan(1)
            expect(
                Math.abs(result.mid.scale - result.expected.scale)
            ).toBeLessThan(0.01)
            expect(
                Math.abs(result.mid.rotate - result.expected.rotate)
            ).toBeLessThan(1)
            // The end of scale (and x) doesn't rebuild the animation.
            expect(result.sameAfterEnd).toBe(true)
            if (split) {
                expect(result.done.scale).toBeGreaterThan(650)
                expect(result.done.scale).toBeLessThan(900)
                expect(result.done.x).toBeGreaterThan(950)
                expect(result.done.x).toBeLessThan(1200)
            }
            expect(result.done.rotate).toBeGreaterThan(1250)
            expect(result.final.x).toBeCloseTo(100, 0)
            expect(result.final.scale).toBeCloseTo(1.5, 2)
            expect(result.final.rotate).toBeCloseTo(90, 0)
        })
    }

    test("opacity in a call with a transform shares its animation", async ({
        page,
    }) => {
        const result = await page.evaluate(async () => {
            const element = document.getElementById("a")!
            window.Motion.animate(
                element,
                { x: 100, opacity: [1, 0] },
                { duration: 1, ease: "linear" }
            )
            await window.nextFrames(2)
            const count = element.getAnimations().length
            await window.waitFrame(500)
            return {
                count,
                x: window.readTransform(element).x,
                opacity: parseFloat(getComputedStyle(element).opacity),
            }
        })
        expect(result.count).toBe(1)
        expect(result.x).toBeGreaterThan(40)
        expect(result.x).toBeLessThan(65)
        expect(result.opacity).toBeCloseTo(1 - result.x / 100, 1)
    })

    test("a speed change retimes the animation rather than rebuild it", async ({
        page,
    }) => {
        const result = await page.evaluate(async () => {
            const element = document.getElementById("a")!
            const animation = window.Motion.animate(
                element,
                { x: 100, y: 50 },
                { duration: 2, ease: "linear" }
            )
            await window.waitFrame(200)
            const [before] = window.transformAnimations(element)
            animation.speed = 2
            await window.nextFrames(2)
            const [after] = window.transformAnimations(element)
            const x0 = window.readTransform(element).x
            await window.waitFrame(300)
            const x1 = window.readTransform(element).x
            return { same: before === after, x0, x1 }
        })
        expect(result.same).toBe(true)
        // 100px in 2s at speed 2: about 30px in 300ms.
        expect(result.x1 - result.x0).toBeGreaterThan(22)
        expect(result.x1 - result.x0).toBeLessThan(40)
    })
})
