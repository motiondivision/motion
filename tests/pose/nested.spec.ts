import { expect, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * Element drag inside a posed card, in
 * dev/html/public/playwright/pose/nested.html.
 */

async function dragKnob(page: any, turn: number) {
    await page.goto(`pose/nested.html?turn=${turn}`)
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
    const start = await page.evaluate(() => (window as any).example.knob())
    const end = { x: start.x + 60, y: start.y + 40 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 10 })
    await frames(page, 2)
    const knob = await page.evaluate(() => (window as any).example.knob())
    const position = await page.evaluate(() => (window as any).example.position())
    await page.mouse.up()
    return { end, knob, position }
}

test.describe("drag() inside a posed card", () => {
    test("the inner drag owns the press", async ({ page }) => {
        const { end, knob, position } = await dragKnob(page, 0)
        expect(position).toBe(0)
        expect(Math.abs(knob.x - end.x)).toBeLessThan(2)
        expect(Math.abs(knob.y - end.y)).toBeLessThan(2)
    })

    test("follows the pointer in the plane of a turned card", async ({ page }) => {
        const { end, knob, position } = await dragKnob(page, 50)
        expect(position).toBe(0)
        expect(Math.abs(knob.x - end.x)).toBeLessThan(3)
        expect(Math.abs(knob.y - end.y)).toBeLessThan(3)
    })
})
