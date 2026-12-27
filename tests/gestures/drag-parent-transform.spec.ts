import { expect, Page, test } from "@playwright/test"
import { dragFromTo, frames, rect } from "./drag-helpers"

/**
 * Vanilla equivalents of drag-scaled-parent.ts and drag-rotated-parent.ts.
 *
 * React passes these with
 * <MotionConfig transformPagePoint={correctParentTransform(ref)}>. Vanilla
 * drag() reads the pointer in its parent's own plane instead.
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
    expect((await rect(page, "#box")).left).toBeGreaterThan(350)
})

for (const transform of [
    "translate(10px, 10px)",
    "scale(2)",
] as const) {
    test(`drag: static parent inside a ${transform} ancestor`, async ({
        page,
    }) => {
        await open(page, `static=${encodeURIComponent(transform)}`)
        const start = await rect(page, "#box")
        const from = { x: start.left + 10, y: start.top + 10 }
        await dragFromTo(page, from, { x: from.x + 100, y: from.y + 100 })
        const end = await rect(page, "#box")
        // The box stays under the pointer.
        expect(end.left - start.left).toBeCloseTo(100, 0)
        expect(end.top - start.top).toBeCloseTo(100, 0)

        // Callbacks get page points, and no measuring elements are left.
        const { point, children } = await page.evaluate(() => ({
            point: (window as any).points.at(-1),
            children: document.getElementById("container")!.children.length,
        }))
        expect(point.x).toBeCloseTo(from.x + 100, 0)
        expect(point.y).toBeCloseTo(from.y + 100, 0)
        expect(children).toBe(1)
    })
}
