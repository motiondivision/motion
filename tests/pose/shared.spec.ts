import { expect, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * A shared layoutId between a posed card and a flat element, in
 * dev/html/public/playwright/pose/shared.html.
 */

type Rect = { left: number; top: number; width: number; height: number }

const call = (page: any, name: string, ...args: any[]) =>
    page.evaluate(
        ([n, a]: [string, any[]]) => (window as any).example[n](...a),
        [name, args]
    )

const near = (a: Rect, b: Rect, tolerance: number) => {
    for (const key of ["left", "top", "width", "height"] as const) {
        expect(Math.abs(a[key] - b[key])).toBeLessThan(tolerance)
    }
}

async function open(page: any) {
    await page.goto("pose/shared.html")
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
}

test.describe("pose() with a shared layoutId", () => {
    test("a flat element opens from where the posed card is shown", async ({ page }) => {
        await open(page)
        const card: Rect = await call(page, "card")
        await call(page, "open", 4)
        await frames(page, 1)
        // On the first frame, it covers the turned, pushed-back card.
        near(await call(page, "modal"), card, 6)

        await page.waitForTimeout(2000)
        const mid: Rect = await call(page, "modal")
        expect(mid.left).toBeGreaterThan(card.left + 50)
        expect(mid.left).toBeLessThan(820 - 50)

        await page.waitForTimeout(2500)
        near(await call(page, "modal"), { left: 820, top: 100, width: 300, height: 400 }, 1)
    })

    test("the posed card returns from where the flat element was", async ({ page }) => {
        await open(page)
        const card: Rect = await call(page, "card")
        await call(page, "open", 0.1)
        await page.waitForTimeout(400)
        await call(page, "close", 4)
        await frames(page, 1)
        near(await call(page, "card"), { left: 820, top: 100, width: 300, height: 400 }, 6)

        await page.waitForTimeout(4500)
        near(await call(page, "card"), card, 1)
    })
})
