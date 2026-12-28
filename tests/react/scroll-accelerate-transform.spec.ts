import { expect, test } from "@playwright/test"

/**
 * Transforms that follow useScroll through useTransform, like a parallax
 * y, play on a native ScrollTimeline with the element's other transforms,
 * so scrolling writes no styles.
 */
test.describe("useScroll transforms on a scroll timeline", () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 800, height: 600 })
        await page.goto("?test=scroll-accelerate-transform")
        await page.waitForSelector("#y")
        await page.waitForTimeout(300)
    })

    const transformTimelines = (page: any, id: string) =>
        page.locator(id).evaluate((el: Element) =>
            el
                .getAnimations()
                .filter((a: any) => "transform" in a.effect.getKeyframes()[0])
                .map((a: any) => a.timeline?.constructor.name)
        )

    test("a lone y plays on a ScrollTimeline", async ({ page }) => {
        expect(await transformTimelines(page, "#y")).toEqual(["ScrollTimeline"])
    })

    test("transforms of one element share one animation", async ({ page }) => {
        expect(await transformTimelines(page, "#combined")).toEqual([
            "ScrollTimeline",
        ])
    })

    test("scrolling writes no styles and moves the element", async ({
        page,
    }) => {
        await page.evaluate(() => {
            ;(window as any).writes = 0
            new MutationObserver(
                (m) => ((window as any).writes += m.length)
            ).observe(document.getElementById("y")!, {
                attributes: true,
                attributeFilter: ["style"],
            })
        })

        for (let i = 1; i <= 10; i++) {
            await page.evaluate((top) => window.scrollTo(0, top), i * 120)
            await page.waitForTimeout(50)
        }
        await page.waitForTimeout(200)

        expect(await page.evaluate(() => (window as any).writes)).toBe(0)

        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        const y = await page
            .locator("#y")
            .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f)
        expect(y).toBeCloseTo((Math.min(1200, maxScroll) / maxScroll) * 200, 0)

        const combined = await page
            .locator("#combined")
            .evaluate((el) => getComputedStyle(el).transform)
        expect(combined).not.toBe("none")
    })

    test("a transform written from JS shows the first scroll", async ({
        page,
    }) => {
        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 4)
        await page.waitForTimeout(200)

        const y = await page
            .locator("#template")
            .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f)
        expect(y).toBeCloseTo(50, 0)
    })

    test("a transform animated off the timeline still follows scroll", async ({
        page,
    }) => {
        const errors: string[] = []
        page.on("pageerror", (error) => errors.push(error.message))

        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 2)
        await page.waitForTimeout(1000)

        const matrix = await page.locator("#animated").evaluate((el) => {
            const { e, f } = new DOMMatrix(getComputedStyle(el).transform)
            return { x: e, y: f }
        })
        expect(matrix.x).toBeCloseTo(100, 0)
        expect(matrix.y).toBeCloseTo(100, 0)
        expect(errors).toEqual([])
    })

    test("a range changed after mount is played", async ({ page }) => {
        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 2)
        await page.waitForTimeout(300)
        await page.evaluate(() => (window as any).setTo(200))
        await page.waitForTimeout(300)

        const y = await page
            .locator("#measured")
            .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f)
        expect(y).toBeCloseTo(100, 0)
        expect(await transformTimelines(page, "#measured")).toEqual([
            "ScrollTimeline",
        ])
    })

    test("a transform set from JS beside it doesn't rebuild it on each set", async ({
        page,
    }) => {
        await page.evaluate(() => {
            const el = document.getElementById("written")!
            const w = window as any
            w.built = 0
            const animate = el.animate
            el.animate = function (...args: any[]) {
                w.built++
                return animate.apply(this, args as any)
            }
            const Effect = w.KeyframeEffect
            w.KeyframeEffect = class extends Effect {
                constructor(target: Element, ...args: any[]) {
                    super(target, ...args)
                    target === el && w.built++
                }
            }
        })

        for (let i = 1; i <= 20; i++) {
            await page.evaluate((v) => (window as any).setWritten(v), i)
            await page.waitForTimeout(20)
        }
        await page.waitForTimeout(200)

        expect(await page.evaluate(() => (window as any).built)).toBeLessThan(5)
        const x = await page
            .locator("#written")
            .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e)
        expect(x).toBeCloseTo(20, 0)
    })

    test("moving off the timeline never shows an old position", async ({
        page,
    }) => {
        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 2)
        await page.waitForTimeout(300)

        const tops: number[] = await page.evaluate(
            () =>
                new Promise<number[]>((resolve) => {
                    const el = document.getElementById("toggled")!
                    const tops: number[] = []
                    ;(window as any).turnOn()
                    const sample = () => {
                        tops.push(el.getBoundingClientRect().top)
                        tops.length < 30
                            ? requestAnimationFrame(sample)
                            : resolve(tops)
                    }
                    requestAnimationFrame(sample)
                })
        )
        for (const top of tops) expect(top).toBeCloseTo(400, 0)
    })

    const readY = (page: any, id: string) =>
        page
            .locator(id)
            .evaluate(
                (el: Element) => new DOMMatrix(getComputedStyle(el).transform).f
            )

    test("removing it from style leaves no transform", async ({ page }) => {
        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 2)
        await page.waitForTimeout(300)
        expect(await readY(page, "#removable")).toBeCloseTo(100, 0)
        expect(await transformTimelines(page, "#removable")).toEqual([
            "ScrollTimeline",
        ])
        await page.evaluate(() => (window as any).removeY())
        await page.waitForTimeout(300)
        expect(await readY(page, "#removable")).toBe(0)
    })

    test("options a native timeline can't follow move it to JS", async ({
        page,
    }) => {
        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 4)
        await page.waitForTimeout(300)
        await page.evaluate(() => (window as any).addOffset())
        await page.waitForTimeout(100)
        await page.evaluate(
            (top) => window.scrollTo(0, top),
            Math.round(maxScroll * 0.3)
        )
        await page.waitForTimeout(300)

        const drawn = await readY(page, "#offset")
        const expected = await page.evaluate(() => {
            const el = document.getElementById("offset")!
            return new DOMMatrix(el.style.transform || "none").f
        })
        expect(drawn).toBeCloseTo(expected, 0)
        expect(drawn).not.toBeCloseTo(60, 0)
    })

    test("opacity on options a native timeline can't follow is written", async ({
        page,
    }) => {
        const maxScroll = await page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight
        )
        await page.evaluate((top) => window.scrollTo(0, top), maxScroll / 2)
        await page.waitForTimeout(300)
        await page.evaluate(() => (window as any).addOffset())
        await page.waitForTimeout(300)

        const opacity = await page
            .locator("#offset-opacity")
            .evaluate((el) => Number(getComputedStyle(el).opacity))
        expect(opacity).toBeCloseTo(1, 1)
    })
})
