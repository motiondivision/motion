import { expect, Page, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * Regression cases from the review of point(), pointer() hits and
 * layout.items() together, in
 * dev/html/public/playwright/geometry/consolidation.html.
 */

async function run(page: Page, name: string) {
    await page.goto("geometry/consolidation.html")
    await page.waitForFunction(() => (window as any).ready)
    return page.evaluate((n: string) => (window as any).cases[n](), name)
}

test.describe("point()", () => {
    test("follows a native animation started after it settled", async ({
        page,
    }) => {
        expect(await run(page, "waapiAfterSettle")).toBeLessThan(0.5)
    })

    test("follows a layout change from a preceding sibling", async ({
        page,
    }) => {
        const { before, after, real } = await run(page, "siblingGrows")
        expect(before).toBeCloseTo(40, 0)
        expect(after).toBeCloseTo(real, 1)
        expect(after).toBeCloseTo(200, 0)
    })

    test("observing changes no selector matches or layout", async ({
        page,
    }) => {
        const r = await run(page, "selectorsUnchanged")
        expect(r.after).toBe(r.height)
        expect(r.empty).toBe(true)
        expect(r.last).toBe(true)
        expect(r.children).toBe(2)
        expect(Math.hypot(r.point.x - r.real.x, r.point.y - r.real.y)).toBeLessThan(0.5)
    })

    test("an image turned in 3D under a perspective", async ({ page }) => {
        const r = await run(page, "image3d")
        for (const k in r) expect(r[k], k).toBeLessThan(0.5)
    })

    test("a shape inside a nested svg", async ({ page }) => {
        expect(await run(page, "nestedSvg")).toBeLessThan(0.5)
    })

    test("absolute and fixed elements in containers they don't scroll with", async ({
        page,
    }) => {
        const r = await run(page, "outOfFlowScroll")
        for (const k in r) expect(r[k], k).toBeLessThan(0.5)
    })

    test("doesn't run other frame callbacks again", async ({ page }) => {
        expect(await run(page, "renderOnce")).toBe(0)
    })
})

test.describe("pointer() hits", () => {
    test("ten coalesced segments over 100 still cards ask each card once", async ({
        page,
    }) => {
        const { hits, calls } = await run(page, "coalescedSweep")
        expect(hits).toEqual(Array.from({ length: 99 }, (_, i) => i + 1))
        expect(calls).toBeLessThanOrEqual(100)
    })

    test("samples are in a static stage's own pixels", async ({ page }) => {
        expect(await run(page, "staticStage")).toEqual({ x: 10, y: 10 })
    })

    test("buttons inside a followed stage still click", async ({ page }) => {
        const at = await run(page, "nestedButton")
        await page.mouse.click(at.x, at.y)
        await frames(page, 2)
        expect(await page.evaluate(() => (window as any).clicks)).toBe(1)
    })

    test("a stage moving under a held, still pointer hits", async ({
        page,
    }) => {
        const stage = await run(page, "movingStage")
        // Hold in the gap between keys 3 and 4 (stage x 400 to 420)
        await page.mouse.move(stage.left + 410, stage.top + 150)
        await page.mouse.down()
        await frames(page, 2)
        // Move the stage 60px left: key 4 (x 420 to 480) passes under
        await page.evaluate(() => (window as any).moveStage(-60))
        await frames(page, 3)
        const hits = await page.evaluate(() => (window as any).hits)
        await page.mouse.up()
        expect(hits).toEqual([[4, "layout"]])
    })

    test("unsubscribing an inline stream stops it", async ({ page }) => {
        const r = await run(page, "inlineUnsubscribe")
        expect(r.during).toBe("none")
        expect(r.after).toBe("")
    })

    test("an item added by items() registers hits", async ({ page }) => {
        const { key } = await run(page, "addedItem")
        await page.mouse.move(key.left - 10, key.y)
        await page.mouse.down()
        await page.mouse.move(key.right + 5, key.y, { steps: 1 })
        await frames(page, 2)
        await page.mouse.up()
        expect(await page.evaluate(() => (window as any).hits)).toEqual([
            "new",
        ])
    })
})
