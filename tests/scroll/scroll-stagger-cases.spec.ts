import { expect, Page, test } from "@playwright/test"

async function settle(page: Page) {
    await page.evaluate(
        () =>
            new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))
            )
    )
}

async function open(page: Page, name: string) {
    await page.goto(`scroll/scroll-stagger-cases.html?case=${name}`)
    await page.waitForFunction(() => (window as any).ready)
    await settle(page)
}

async function scrollTo(page: Page, progress: number) {
    await page.evaluate(
        (p) =>
            window.scrollTo(
                0,
                (document.documentElement.scrollHeight - window.innerHeight) * p
            ),
        progress
    )
    await settle(page)
    await settle(page)
}

/**
 * Opacity runs on WAAPI and width on the main thread, so they should agree.
 */
const readBoxes = (page: Page) =>
    page.evaluate(() =>
        ["a", "b", "c"].map((id) => {
            const style = getComputedStyle(document.getElementById(id)!)
            return [parseFloat(style.opacity), parseFloat(style.width) / 100]
        })
    )

test.describe("A stagger on a scroll timeline", () => {
    test.use({ viewport: { width: 500, height: 500 } })

    test("agrees on WAAPI and the main thread over a reversed view range", async ({
        page,
    }) => {
        await open(page, "reversed")
        for (const progress of [1275 / 3500, 1350 / 3500, 1425 / 3500]) {
            await scrollTo(page, progress)
            for (const [opacity, width] of await readBoxes(page)) {
                expect(opacity).toBeCloseTo(width, 1)
            }
        }
    })

    test("agrees on WAAPI and the main thread when it repeats", async ({
        page,
    }) => {
        await open(page, "repeat")
        /**
         * Away from the ends of repeats, where WAAPI is already at the
         * start of the next.
         */
        for (const progress of [0.4, 0.65, 0.9]) {
            await scrollTo(page, progress)
            for (const [opacity, width] of await readBoxes(page)) {
                expect(opacity).toBeCloseTo(width, 1)
            }
        }
    })

    test("keeps transforms with different durations on the compositor", async ({
        page,
    }) => {
        await open(page, "durations")
        const supported = await page.evaluate(
            () => typeof (window as any).ScrollTimeline === "function"
        )
        test.skip(!supported, "No ScrollTimeline in this browser")

        expect(
            await page.evaluate(() =>
                document
                    .getElementById("a")!
                    .getAnimations()
                    .map((a) => a.timeline?.constructor.name)
            )
        ).toEqual(["ScrollTimeline"])

        /**
         * A quarter of the 2s animation: x is halfway through its 1s and
         * scale a quarter through its 2s.
         */
        await scrollTo(page, 0.25)
        const matrix = await page.evaluate(
            () =>
                new DOMMatrix(
                    getComputedStyle(document.getElementById("a")!).transform
                )
        )
        expect(matrix.m41).toBeCloseTo(100, 0)
        expect(matrix.m11).toBeCloseTo(1.25, 1)
    })
})
