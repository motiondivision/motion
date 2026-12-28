import { expect, Page, test } from "@playwright/test"

async function settle(page: Page) {
    await page.evaluate(
        () =>
            new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve))
            )
    )
}

/**
 * Three boxes, each 1s long, staggered by 1s, so the group is 3s long.
 * Halfway down the page, the first has finished, the second is halfway
 * and the third hasn't started.
 */
test.describe("A stagger on a scroll timeline follows the group's clock", () => {
    test.use({ viewport: { width: 500, height: 500 } })

    test("halfway down the page", async ({ page }) => {
        await page.goto("scroll/scroll-stagger-clock.html")
        await page.waitForFunction(() => (window as any).ready)
        await settle(page)

        await page.evaluate(() =>
            window.scrollTo(
                0,
                (document.documentElement.scrollHeight - window.innerHeight) / 2
            )
        )
        await settle(page)
        await settle(page)

        const { opacity, x } = await page.evaluate(() => ({
            opacity: [...document.querySelectorAll(".opacity")].map((el) =>
                parseFloat(getComputedStyle(el).opacity)
            ),
            x: [...document.querySelectorAll(".x")].map(
                (el) => new DOMMatrix(getComputedStyle(el).transform).m41
            ),
        }))

        ;[1, 0.5, 0].forEach((expected, i) => {
            expect(opacity[i]).toBeCloseTo(expected, 1)
            expect(x[i] / 100).toBeCloseTo(expected, 1)
        })
    })
})
