import { expect, Page, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * Checks for pointer() and layout.on("hit", stream) in
 * dev/html/public/playwright/pointer/hits.html with real pointer events.
 *
 * The stage is at (60, 60) in the page, 900 x 400. Row keys are 60 x 200,
 * 80 apart, centred: key i spans x = 420 + (i - 4) * 80 to + 60 and
 * y = 100 to 300 in the stage.
 */

interface Hit {
    index: number
    cause: "press" | "pointer" | "layout"
    x: number
    y: number
    time: number
}

const STAGE = { x: 60, y: 60 }

async function open(page: Page, query = "") {
    await page.goto("pointer/hits.html" + query)
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
}

const hits = (page: Page) =>
    page.evaluate(() => (window as any).example.hits) as Promise<Hit[]>

test.describe("pointer() and layout hits", () => {
    test("one fast movement enters every key it crosses, in order", async ({
        page,
    }) => {
        await open(page)
        await page.mouse.move(STAGE.x + 20, STAGE.y + 200)
        await page.mouse.down()
        // One pointermove from left of key 0 to right of key 8
        await page.mouse.move(STAGE.x + 880, STAGE.y + 200, { steps: 1 })
        await frames(page, 2)
        await page.mouse.up()

        const found = await hits(page)
        expect(found.map((h) => h.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
        expect(found.every((h) => h.cause === "pointer")).toBe(true)
        // Entry points are each key's left edge, in the stage's pixels
        found.forEach((h, i) => {
            expect(h.x).toBeCloseTo(100 + i * 80, 0)
            expect(h.y).toBeCloseTo(200, 0)
        })
        // Times increase through the movement
        for (let i = 1; i < found.length; i++) {
            expect(found[i].time).toBeGreaterThanOrEqual(found[i - 1].time)
        }
    })

    test("a press on a key reports a press", async ({ page }) => {
        await open(page)
        await page.mouse.move(STAGE.x + 450, STAGE.y + 200)
        await page.mouse.down()
        await frames(page, 1)
        expect((await hits(page)).map((h) => [h.index, h.cause])).toEqual([
            [4, "press"],
        ])
        await page.mouse.up()
    })

    test("keys moving under a held, still pointer report layout hits", async ({
        page,
    }) => {
        await open(page)
        // Hold in the gap between keys 3 and 4 (x 400 to 420)
        await page.mouse.move(STAGE.x + 410, STAGE.y + 200)
        await page.mouse.down()
        await frames(page, 2)
        expect(await hits(page)).toEqual([])

        // Slide the row 240px right in one frame: keys 1, 2 and 3 pass under
        await page.evaluate(() => (window as any).example.offset.set(240))
        await frames(page, 3)
        const found = await hits(page)
        expect(found.map((h) => h.cause)).toEqual([
            "layout",
            "layout",
            "layout",
        ])
        // Key 3 is nearest, so it arrives first
        expect(found.map((h) => h.index)).toEqual([3, 2, 1])
        await page.mouse.up()

        // Released, moving keys no longer hit
        await page.evaluate(() => (window as any).example.clear())
        await page.evaluate(() => (window as any).example.offset.set(0))
        await frames(page, 3)
        expect(await hits(page)).toEqual([])
    })

    test("hovering sweeps hit without a press", async ({ page }) => {
        await open(page)
        await page.mouse.move(STAGE.x + 20, STAGE.y + 200)
        await page.mouse.move(STAGE.x + 200, STAGE.y + 200, { steps: 1 })
        await frames(page, 1)
        expect((await hits(page)).map((h) => h.index)).toEqual([0, 1])
    })

    test("samples are in the stage's pixels through transformed ancestors", async ({
        page,
    }) => {
        await open(page, "?nested")
        // Press the centre of the stage, wherever it is on screen
        const centre = await page.evaluate(() => {
            const r = document.getElementById("stage")!.getBoundingClientRect()
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        })
        await page.mouse.move(centre.x, centre.y)
        await page.mouse.down()
        await frames(page, 1)
        const [x, y] = await page.evaluate(() =>
            (window as any).example.points.at(-1)
        )
        expect(x).toBeCloseTo(450, 0)
        expect(y).toBeCloseTo(200, 0)
        expect((await hits(page)).map((h) => [h.index, h.cause])).toEqual([
            [4, "press"],
        ])
        await page.mouse.up()
    })

    test("corners() match the browser's projection of a turned 3D ring", async ({
        page,
    }) => {
        await open(page, "?arrangement=ring")
        for (const angle of [0, 17, 133]) {
            await page.evaluate(
                (a) => (window as any).example.angle.set(a),
                angle
            )
            await frames(page, 2)
            const { corners, rects } = await page.evaluate(() => {
                const e = (window as any).example
                return {
                    corners: e
                        .rects()
                        .map((_: unknown, i: number) => e.corners(i)),
                    rects: e.rects(),
                }
            })
            corners.forEach((c: { x: number; y: number }[], i: number) => {
                const xs = c.map((p) => p.x)
                const ys = c.map((p) => p.y)
                expect(Math.min(...xs)).toBeCloseTo(rects[i].left, 0)
                expect(Math.max(...xs)).toBeCloseTo(rects[i].right, 0)
                expect(Math.min(...ys)).toBeCloseTo(rects[i].top, 0)
                expect(Math.max(...ys)).toBeCloseTo(rects[i].bottom, 0)
            })
        }
    })

    test("a held selection box follows a turning ring", async ({ page }) => {
        await open(page, "?arrangement=ring")
        // A box over the front of the ring
        const box = [400, 150, 500, 250]
        const front = await page.evaluate(
            (b) => (window as any).example.selected(b),
            box
        )
        expect(front).toEqual([0])
        await page.evaluate(() => (window as any).example.angle.set(-40))
        await frames(page, 2)
        const turned = await page.evaluate(
            (b) => (window as any).example.selected(b),
            box
        )
        expect(turned).toEqual([1])
    })
})
