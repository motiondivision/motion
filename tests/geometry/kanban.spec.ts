import { expect, Page, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * A sortable, filterable kanban board in
 * dev/html/public/playwright/geometry/kanban.html: columns are pose()
 * layouts placed by CSS, with items(), point() tooltips, pointer() hits,
 * nested buttons and selection rectangles together.
 */

async function run(page: Page, name: string) {
    await page.goto("geometry/kanban.html")
    await page.waitForFunction(() => (window as any).ready)
    return page.evaluate((n: string) => (window as any).cases[n](), name)
}

test("a tooltip follows its card through a filter animation", async ({
    page,
}) => {
    expect(await run(page, "tooltipDuringFilter")).toBeLessThan(0.5)
})

test("a tooltip follows its card when the column slides and scrolls", async ({
    page,
}) => {
    const { slide, scroll, scrollMoving } = await run(
        page,
        "tooltipColumnMoves"
    )
    /**
     * WebKit samples a native animation when it's read, so the truth can
     * be a few milliseconds ahead of the frame: allow 1px while sliding.
     */
    expect(slide, "slide").toBeLessThan(1)
    expect(scrollMoving, "scroll while sliding").toBeLessThan(1)
    expect(scroll, "scroll").toBeLessThan(0.5)
})

test("card buttons click while the board reports hits", async ({ page }) => {
    const at = await run(page, "buttons")
    await page.mouse.click(at.x, at.y)
    await frames(page, 2)
    expect(await page.evaluate(() => (window as any).clicks)).toEqual([
        "c1-2",
    ])
})

test("hits follow a sort and a card moved to another column", async ({
    page,
}) => {
    const r = await run(page, "hitsAfterChanges")
    // Sweep down column A, then column B
    for (const col of [r.columnA, r.columnB]) {
        await page.mouse.move(col.x, col.top)
        await page.mouse.down()
        await page.mouse.move(col.x, col.bottom, { steps: 1 })
        await frames(page, 2)
        await page.mouse.up()
    }
    const hits: string[] = await page.evaluate(() => (window as any).hits)
    expect(hits).toEqual([...r.order, ...r.columnBOrder])
    expect(r.columnBOrder[0]).toBe(r.moved)
})

test("hits in a scrolled column land on the cards under the pointer", async ({
    page,
}) => {
    const r = await run(page, "hitsScrolled")
    await page.mouse.move(r.x, r.top)
    await page.mouse.down()
    await page.mouse.move(r.x, r.bottom, { steps: 1 })
    await frames(page, 2)
    await page.mouse.up()
    expect(await page.evaluate(() => (window as any).hits)).toEqual(["c0-5"])
})

test("corners() of CSS placed cards match where they're drawn", async ({
    page,
}) => {
    const { still, scrolled, animating } = await run(page, "cornersOfCssCards")
    expect(still, "still").toBeLessThan(0.5)
    expect(scrolled, "scrolled").toBeLessThan(0.5)
    expect(animating, "animating").toBeLessThan(0.5)
})

test("a selection rectangle selects the cards it covers", async ({ page }) => {
    expect(await run(page, "marquee")).toEqual(["c0-1", "c0-2", "c0-3"])
})
