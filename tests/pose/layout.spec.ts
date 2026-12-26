import { expect, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * animateLayout() with pose() in dev/html/public/playwright/pose/layout.html:
 * items move in the plane of a tilted, turned board in perspective.
 */

async function open(page: any) {
    await page.goto("pose/layout.html")
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
}

test.describe("animateLayout() with pose()", () => {
    test("moves an item in the board's own plane", async ({ page }) => {
        await open(page)
        const before = await page.evaluate(() => (window as any).example.offset(0))
        await page.evaluate(() => (window as any).example.move(4))
        await frames(page, 2)
        const after = await page.evaluate(() => (window as any).example.offset(0))
        expect(after[0] - before[0]).toBeGreaterThan(300)

        await page.waitForTimeout(2000)
        const m = await page.evaluate(() => (window as any).example.transform(0))
        // A rigid move along the board: no scale, skew or turn.
        expect(m.a).toBeCloseTo(1, 3)
        expect(m.d).toBeCloseTo(1, 3)
        expect(m.b).toBeCloseTo(0, 3)
        expect(m.c).toBeCloseTo(0, 3)
        // About halfway from the old slot to the new one, in board pixels.
        const t = (before[0] - after[0] - m.x) / (before[0] - after[0])
        expect(t).toBeGreaterThan(0.35)
        expect(t).toBeLessThan(0.65)
        expect((before[1] - after[1] - m.y) / (before[1] - after[1])).toBeCloseTo(t, 1)
    })

    test("hands a posed item back to CSS through the board's plane", async ({ page }) => {
        await open(page)
        await page.evaluate(() => (window as any).example.pose())
        await frames(page, 2)
        const shown = await page.evaluate(() => (window as any).example.transform(2))
        expect(shown.x).toBeCloseTo(80, 0)

        await page.evaluate(() => (window as any).example.release(0.6))
        await frames(page, 1)
        const start = await page.evaluate(() => (window as any).example.transform(2))
        // Still turned 10deg on the first frame: it starts where it was shown.
        expect(Math.atan2(start.b, start.a) * (180 / Math.PI)).toBeGreaterThan(8)

        await page.waitForTimeout(900)
        const layout = await page.evaluate(() => ({
            arranged: !!(window as any).example.layout.arrangement,
            transform: (window as any).example.cards[2].style.transform,
        }))
        expect(layout.arranged).toBe(false)
        expect(layout.transform).toBe("")
    })
})
