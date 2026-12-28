import { expect, Page, test } from "@playwright/test"
import { frames } from "./drag-helpers"

/**
 * Checks for the constraints example in
 * dev/html/public/playwright/gestures/photo-viewer.html. Each test plays an
 * input sequence with the real browser pointer pipeline and checks what a
 * person would notice: the photo always covers the viewer when it comes to
 * rest, nothing jumps on release, and a zoom keeps the point under the
 * pointer unless an edge stops it.
 *
 * To adapt them to another implementation, keep the sequences and the
 * invariants, and change how state is read.
 */

interface State {
    x: number
    y: number
    scale: number
    slider: number
    animating: boolean
}

const state = (page: Page) =>
    page.evaluate(() => (window as any).example.state()) as Promise<State>

const open = async (page: Page) => {
    await page.goto("gestures/photo-viewer.html")
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
}

/**
 * Wait until nothing is animating, and return where everything rests.
 */
async function rest(page: Page) {
    await page.waitForFunction(
        () => !(window as any).example.state().animating,
        null,
        { timeout: 5000 }
    )
    await frames(page, 2)
    return state(page)
}

/**
 * Record a value every frame while `act` runs, and for `ms` after.
 */
async function record(
    page: Page,
    read: string,
    act: () => Promise<void>,
    ms = 600
) {
    await page.evaluate((read) => {
        const w = window as any
        w.samples = []
        const tick = () => {
            w.samples.push(
                new Function("s", `return s.${read}`)(w.example.state())
            )
            w.recording = requestAnimationFrame(tick)
        }
        tick()
    }, read)
    await act()
    await page.waitForTimeout(ms)
    return page.evaluate(() => {
        const w = window as any
        cancelAnimationFrame(w.recording)
        return w.samples as number[]
    })
}

/**
 * The biggest change between two frames.
 */
const biggestStep = (samples: number[]) =>
    Math.max(...samples.slice(1).map((v, i) => Math.abs(v - samples[i])))

/**
 * Where x/y can rest at a scale, from the page's own constraints.
 */
const limitsAt = (page: Page, scale: number) =>
    page.evaluate((scale) => {
        const { bounds, photo } = (window as any).example
        return bounds.for(photo).at({ scale })
    }, scale) as Promise<{
        left: number
        right: number
        top: number
        bottom: number
    }>

async function zoomTo(page: Page, scale: number) {
    await page.evaluate(
        (scale) => (window as any).example.zoomAt(300, 250, scale),
        scale
    )
    return rest(page)
}

async function dragOn(
    page: Page,
    from: { x: number; y: number },
    by: { x: number; y: number },
    { steps = 10, wait = 16, hold = 0, release = true } = {}
) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    for (let i = 1; i <= steps; i++) {
        await page.mouse.move(
            from.x + (by.x * i) / steps,
            from.y + (by.y * i) / steps
        )
        await page.waitForTimeout(wait)
    }
    hold && (await page.waitForTimeout(hold))
    release && (await page.mouse.up())
}

test.describe("photo viewer", () => {
    test("at 1x the photo can't move", async ({ page }) => {
        await open(page)
        await dragOn(
            page,
            { x: 300, y: 250 },
            { x: 150, y: 100 },
            { hold: 100 }
        )
        const { x, y } = await rest(page)
        expect(x).toBeCloseTo(0, 0)
        expect(y).toBeCloseTo(0, 0)
    })

    test("dragged past an edge, it comes to rest at the edge", async ({
        page,
    }) => {
        await open(page)
        await zoomTo(page, 2)
        const limits = await limitsAt(page, 2)

        await dragOn(page, { x: 200, y: 200 }, { x: 400, y: 0 }, { hold: 100 })
        const { x } = await rest(page)
        expect(x).toBeCloseTo(limits.right, 0)
    })

    test("thrown, it comes to rest inside the limits", async ({ page }) => {
        await open(page)
        await zoomTo(page, 2)
        const limits = await limitsAt(page, 2)

        await dragOn(
            page,
            { x: 200, y: 200 },
            { x: -150, y: 80 },
            {
                steps: 4,
                wait: 8,
            }
        )
        const { x, y } = await rest(page)
        expect(x).toBeGreaterThanOrEqual(limits.left - 0.5)
        expect(x).toBeLessThanOrEqual(limits.right + 0.5)
        expect(y).toBeGreaterThanOrEqual(limits.top - 0.5)
        expect(y).toBeLessThanOrEqual(limits.bottom + 0.5)
    })

    test("nothing jumps on release past an edge", async ({ page }) => {
        await open(page)
        await zoomTo(page, 2)

        await dragOn(
            page,
            { x: 200, y: 200 },
            { x: 400, y: 0 },
            {
                hold: 100,
                release: false,
            }
        )
        const samples = await record(page, "x", () => page.mouse.up())
        expect(biggestStep(samples)).toBeLessThan(15)
    })

    test("double-click zooms about the pointer", async ({ page }) => {
        await open(page)

        // Away from the edges, the point under the pointer stays put
        await page.mouse.dblclick(330, 270)
        const near = await rest(page)
        expect(near.scale).toBeCloseTo(2.5, 2)
        // The point 30, 20 from the centre is now 75, 50 from the photo's
        expect(near.x).toBeCloseTo(-45, 0)
        expect(near.y).toBeCloseTo(-30, 0)

        // Zooming out at a corner would leave a gap, so the edges stop
        // it and the photo fills the viewer again
        await page.mouse.dblclick(110, 110)
        const out = await rest(page)
        expect(out.scale).toBeCloseTo(1, 2)
        expect(out.x).toBeCloseTo(0, 0)
        expect(out.y).toBeCloseTo(0, 0)
    })

    test("measurements give the same limits without the page", async ({
        page,
    }) => {
        await open(page)
        const same = await page.evaluate(() => {
            const { bounds, photo } = (window as any).example
            const { constrain } = (window as any).MotionDOM
            const measurements = bounds.for(photo).measure()
            const replay = constrain(JSON.parse(JSON.stringify(measurements)))
            return [1, 2, 3.5].every(
                (scale) =>
                    JSON.stringify(replay.at({ scale })) ===
                    JSON.stringify(bounds.for(photo).at({ scale }))
            )
        })
        expect(same).toBe(true)
    })
})

test.describe("slider", () => {
    const thumb = { x: 128, y: 488 }

    test("dragged past the end, it stretches and springs back", async ({
        page,
    }) => {
        await open(page)
        await dragOn(
            page,
            thumb,
            { x: 400, y: 0 },
            {
                hold: 100,
                release: false,
            }
        )

        // It stretched past 240, but less than the pointer moved
        const held = (await state(page)).slider
        expect(held).toBeGreaterThan(250)
        expect(held).toBeLessThan(400)

        // No jump on release
        const samples = await record(page, "slider", () => page.mouse.up())
        expect(Math.abs(samples[0] - held)).toBeLessThan(15)
        expect(biggestStep(samples)).toBeLessThan(15)
        expect((await rest(page)).slider).toBeCloseTo(240, 0)
    })

    test("an animation past the end resists, then springs back", async ({
        page,
    }) => {
        await open(page)
        const samples = await record(
            page,
            "slider",
            () =>
                page.evaluate(() => {
                    const { slider } = (window as any).example
                    ;(window as any).Motion.animate(slider, 400, {
                        duration: 0.3,
                    })
                }),
            1200
        )
        const peak = Math.max(...samples)
        expect(peak).toBeGreaterThan(250)
        expect(peak).toBeLessThan(300)
        expect((await rest(page)).slider).toBeCloseTo(240, 0)
    })

    test("set() past the end springs back", async ({ page }) => {
        await open(page)
        await page.evaluate(() => (window as any).example.slider.set(-100))
        expect((await rest(page)).slider).toBeCloseTo(0, 0)
    })
})
