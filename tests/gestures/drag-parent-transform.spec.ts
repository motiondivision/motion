import { expect, Page, test } from "@playwright/test"
import { dragFromTo, frames, rect } from "./drag-helpers"

/**
 * Vanilla equivalents of drag-scaled-parent.ts and drag-rotated-parent.ts.
 *
 * React needs <MotionConfig transformPagePoint={correctParentTransform(ref)}>.
 * Vanilla drag() maps the pointer through transformed parents itself.
 */

const open = async (page: Page, query: string) => {
    await page.goto(`gestures/drag-parent-transform.html?${query}`)
    await frames(page, 2)
}

for (const scale of [0.5, 2]) {
    test(`drag: follows the pointer in a scale(${scale}) parent`, async ({
        page,
    }) => {
        await open(page, `scale=${scale}`)
        await dragFromTo(page, { x: 10, y: 10 }, { x: 110, y: 110 })
        const { left, top } = await rect(page, "#box")
        expect(left).toBeGreaterThan(80)
        expect(left).toBeLessThan(120)
        expect(top).toBeGreaterThan(80)
        expect(top).toBeLessThan(120)
    })
}

test("drag: follows the pointer in a rotate(180deg) parent", async ({
    page,
}) => {
    await open(page, "rotate=180")

    // The child is at the top left of a 400x400 parent rotated around its
    // centre, so it renders at (300, 300)
    const start = await rect(page, "#box")
    expect(start.left).toBeCloseTo(300, 0)

    await dragFromTo(page, { x: 350, y: 350 }, { x: 450, y: 350 })
    expect((await rect(page, "#box")).left).toBeCloseTo(400, 0)
})

test("drag: follows the pointer through nested parents that don't commute", async ({
    page,
}) => {
    await open(page, "nested")
    const start = await rect(page, "#box")
    const x = (start.left + start.right) / 2
    const y = (start.top + start.bottom) / 2

    await dragFromTo(page, { x, y }, { x: x + 100, y })
    const end = await rect(page, "#box")
    expect(end.left - start.left).toBeCloseTo(100, 0)
    expect(end.top - start.top).toBeCloseTo(0, 0)
})

test("drag: keeps up with a window scroll in a scaled parent", async ({
    page,
}) => {
    await open(page, "scale=0.5&tall")
    await page.mouse.move(10, 10)
    await page.mouse.down()
    for (let i = 1; i <= 4; i++) {
        await page.mouse.move(10 + i * 10, 10 + i * 10)
        await frames(page, 1)
    }
    const before = await rect(page, "#box")

    // The pointer stays still while the page scrolls under it
    await page.evaluate(() => window.scrollBy(0, 100))
    await frames(page, 3)
    const after = await rect(page, "#box")
    await page.mouse.up()

    expect(after.top).toBeCloseTo(before.top, 0)
})
