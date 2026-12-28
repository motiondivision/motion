import { expect, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * layout.items() in dev/html/public/playwright/pose/items.html: a CSS grid
 * placed by CSS, and a posed shelf with pages.
 */

async function open(page: any) {
    await page.goto("pose/items.html")
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
}

const ex = (page: any, fn: string, ...args: any[]) =>
    page.evaluate(
        ([fn, args]: any) => (window as any).example[fn](...args),
        [fn, args]
    )

test.describe("layout.items()", () => {
    test("a removed grid tile exits where it was while the grid closes up", async ({
        page,
    }) => {
        await open(page)
        const removed = await ex(page, "box", "grid1")
        const mover = await ex(page, "box", "grid2")
        await ex(page, "filterTiles", [0, 2, 3, 4, 5, 6, 7], 2)
        await frames(page, 2)

        // No jump: the removed tile is where it was, and the mover has
        // only begun to move (two frames of a 2 s move).
        const start = await ex(page, "box", "grid1")
        expect(start.x).toBeCloseTo(removed.x, 0)
        expect(start.y).toBeCloseTo(removed.y, 0)
        const moverStart = await ex(page, "box", "grid2")
        expect(Math.abs(moverStart.x - mover.x)).toBeLessThan(6)

        await page.waitForTimeout(1000)
        // Halfway: fading, and the mover is halfway to the free cell.
        const opacity = await ex(page, "opacity", "grid1")
        expect(opacity).toBeGreaterThan(0.2)
        expect(opacity).toBeLessThan(0.8)
        const mid = await ex(page, "box", "grid2")
        expect(mid.x).toBeLessThan(mover.x - 25)
        expect(mid.x).toBeGreaterThan(removed.x + 25)

        await page.waitForTimeout(1300)
        expect(await ex(page, "connected", "grid1")).toBe(false)
        const end = await ex(page, "box", "grid2")
        expect(end.x).toBeCloseTo(removed.x, 0)
    })

    test("a removed shelf card exits in place; the next card takes its page", async ({
        page,
    }) => {
        await open(page)
        const removed = await ex(page, "box", "shelf2")
        const next = await ex(page, "box", "shelf3")
        await ex(page, "removeCard", 2, 2)
        await frames(page, 2)
        const start = await ex(page, "box", "shelf2")
        expect(start.x).toBeCloseTo(removed.x, 0)
        expect(await page.evaluate(() => (window as any).example.pages.count)).toBe(4)
        expect(await page.evaluate(() => (window as any).example.pages.get())).toBe(2)

        await page.waitForTimeout(1000)
        const opacity = await ex(page, "opacity", "shelf2")
        expect(opacity).toBeGreaterThan(0.2)
        expect(opacity).toBeLessThan(0.8)
        const mid = await ex(page, "box", "shelf3")
        expect(mid.x).toBeLessThan(next.x - 30)

        await page.waitForTimeout(1300)
        expect(await ex(page, "connected", "shelf2")).toBe(false)
        const end = await ex(page, "box", "shelf3")
        expect(end.x).toBeCloseTo(removed.x, 0)
    })

    test("the DOM order follows, so the grid shows the new order", async ({
        page,
    }) => {
        await open(page)
        const first = await ex(page, "box", "grid0")
        await ex(page, "reorderTiles", [7, 6, 5, 4, 3, 2, 1, 0])
        expect(await ex(page, "order", "grid")).toEqual([
            "grid7", "grid6", "grid5", "grid4", "grid3", "grid2", "grid1", "grid0",
        ])
        const moved = await ex(page, "box", "grid7")
        expect(moved.x).toBeCloseTo(first.x, 0)
        expect(moved.y).toBeCloseTo(first.y, 0)
    })
})
