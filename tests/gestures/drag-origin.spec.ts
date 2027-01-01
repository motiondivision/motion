import { expect, test } from "@playwright/test"
import { center, dragFromTo, frames, rect, translate } from "./drag-helpers"

/**
 * Pointer offsets are in px, so a drag has to start from the px value of
 * whatever x is set to. The box is 100px wide, with a 20px font size and
 * --offset set to 30px.
 */
const origins: [x: string, px: number][] = [
    ["20px", 20],
    ["50%", 50],
    ["2em", 40],
    ["calc(50% + 10px)", 60],
    ["var(--offset)", 30],
    ["calc(var(--offset) * 2)", 60],
]

test.describe("drag: starts from the px value of", () => {
    for (const [x, px] of origins) {
        for (const rotate of [0, 90]) {
            test(`${x}${rotate ? " on a rotated element" : ""}`, async ({
                page,
            }) => {
                await page.goto(
                    `gestures/drag-origin.html?rotate=${rotate}&x=` +
                        encodeURIComponent(x)
                )
                await frames(page)
                expect(await translate(page, "#box")).toEqual({ x: px, y: 0 })

                const from = await center(page, "#box")
                await dragFromTo(page, from, { x: from.x + 70, y: from.y })
                expect(await translate(page, "#box")).toEqual({
                    x: px + 70,
                    y: 0,
                })
            })
        }

        test(`${x} in a value the element doesn't show`, async ({ page }) => {
            await page.goto(
                "gestures/drag-origin.html?external&x=" + encodeURIComponent(x)
            )
            await frames(page)
            const from = await center(page, "#box")
            await dragFromTo(page, from, { x: from.x + 70, y: from.y })
            expect(await page.evaluate(() => (window as any).x.get())).toBe(
                px + 70
            )
            expect(await translate(page, "#box")).toEqual({ x: 0, y: 0 })
        })
    }
})

for (const [x, resized] of [
    ["20px", 40],
    ["50%", 100],
    ["20%", 40],
    ["var(--offset)", 60],
] as const) {
    test(`drag: keeps ${x} in proportion when its constraints resize before the first drag`, async ({
        page,
    }) => {
        await page.goto(
            "gestures/drag-origin.html?constrained&x=" + encodeURIComponent(x)
        )
        await frames(page, 3)
        await page.evaluate(() => {
            document.getElementById("parent")!.style.width = "300px"
        })
        await expect
            .poll(() => translate(page, "#box"))
            .toEqual({ x: resized, y: 0 })
    })
}

test("drag: animate() then scales a rotated element from 1", async ({
    page,
}) => {
    await page.goto("gestures/drag-origin.html?rotate=90&x=20px")
    await frames(page)
    const from = await center(page, "#box")
    await dragFromTo(page, from, { x: from.x + 70, y: from.y })

    await page.evaluate(() => {
        const box = document.getElementById("box")!
        ;(window as any).Motion.animate(
            box,
            { scale: 2 },
            { duration: 10, ease: "linear" }
        )
    })
    await frames(page, 4)

    // 100px wide and rotated, so its width on screen is its height
    const { height } = await rect(page, "#box")
    expect(height).toBeGreaterThanOrEqual(100)
    expect(height).toBeLessThan(150)
})
