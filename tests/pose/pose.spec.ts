import { expect, Page, test } from "@playwright/test"
import { frames } from "../gestures/drag-helpers"

/**
 * Checks for pose() in dev/html/public/playwright/pose/pose.html with the
 * real pointer pipeline: hit testing, pointer capture, perspective and
 * transformed ancestors.
 */

interface State {
    position: number
    target: number
    held: boolean
    animating: boolean
    changes: number
    captured: boolean
}

const state = (page: Page) =>
    page.evaluate(() => (window as any).example.state()) as Promise<State>

async function open(page: Page, query = "") {
    await page.goto("pose/pose.html" + query)
    await page.waitForFunction(() => !!(window as any).example)
    await frames(page, 2)
}

async function rest(page: Page) {
    await page.waitForFunction(
        () => {
            const s = (window as any).example.state()
            return !s.animating && !s.held
        },
        null,
        { timeout: 5000 }
    )
    await frames(page, 2)
    return state(page)
}

/**
 * The card under a viewport point.
 */
const cardAt = (page: Page, x: number, y: number) =>
    page.evaluate(
        ([x, y]) => {
            const el = document.elementFromPoint(x, y) as HTMLElement | null
            return el?.dataset.index === undefined ? -1 : Number(el.dataset.index)
        },
        [x, y]
    )

/**
 * Where a point of a card, as a fraction of its box, is on screen.
 * Reads the card's transformed quad through the browser.
 */
const centreOf = (page: Page, index: number) =>
    page.evaluate((i) => {
        const r = document.querySelectorAll(".card")[i].getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, index)

async function press(page: Page, x: number, y: number) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await frames(page, 1)
}

async function moveTo(page: Page, x: number, y: number, steps = 6) {
    await page.mouse.move(x, y, { steps })
    await frames(page, 1)
}

test.describe("pose: shelf", () => {
    test("the grabbed point stays under the pointer", async ({ page }) => {
        await open(page)
        const start = await centreOf(page, 3)
        // Grab 30px right of centre.
        await press(page, start.x + 30, start.y)
        await moveTo(page, start.x + 30 - 135, start.y)
        const s = await state(page)
        expect(s.position).toBeCloseTo(3.75, 2)
        const now = await centreOf(page, 3)
        expect(now.x + 30).toBeCloseTo(start.x + 30 - 135, 0)
        // Rest before letting go: a release without velocity.
        await page.waitForTimeout(150)
        await page.mouse.up()
        expect((await rest(page)).position).toBe(4)
    })

    test("reads the pointer through a rotated, scaled ancestor", async ({
        page,
    }) => {
        await open(page, "?nested")
        const start = await centreOf(page, 3)
        // Move 100 local px left: on screen, rotated 8° and scaled 0.8.
        const a = (8 * Math.PI) / 180
        const dx = -100 * 0.8 * Math.cos(a)
        const dy = -100 * 0.8 * Math.sin(a)
        await press(page, start.x, start.y)
        await moveTo(page, start.x + dx, start.y + dy)
        const s = await state(page)
        expect(s.position).toBeCloseTo(3 + 100 / 180, 2)
        expect(await cardAt(page, start.x + dx, start.y + dy)).toBe(3)
        await page.mouse.up()
    })

    test("a press in a gap moves the nearest card", async ({ page }) => {
        await open(page, "?pitch=220")
        const c = await centreOf(page, 3)
        // Cards are 120 wide, 220 apart: 100px right of centre is a gap.
        expect(await cardAt(page, c.x + 100, c.y)).toBe(-1)
        await press(page, c.x + 100, c.y)
        expect((await state(page)).held).toBe(true)
        await moveTo(page, c.x + 100 - 110, c.y)
        expect((await state(page)).position).toBeCloseTo(3.5, 2)
        await page.mouse.up()
    })

    test("a flick throws further than the hand moved", async ({ page }) => {
        await open(page)
        const c = await centreOf(page, 3)
        await press(page, c.x, c.y)
        await page.mouse.move(c.x - 200, c.y, { steps: 4 })
        await page.mouse.up()
        const s = await rest(page)
        expect(s.position).toBeGreaterThan(4)
        expect(Number.isInteger(s.position)).toBe(true)
    })

    test("a press mid-throw catches it where it is", async ({ page }) => {
        await open(page)
        const c = await centreOf(page, 3)
        await press(page, c.x, c.y)
        await page.mouse.move(c.x - 300, c.y, { steps: 3 })
        await page.mouse.up()
        await frames(page, 6)
        const moving = await state(page)
        expect(moving.animating).toBe(true)
        await page.mouse.down()
        await frames(page, 1)
        const caught = await state(page)
        expect(caught.animating).toBe(false)
        await frames(page, 10)
        expect((await state(page)).position).toBeCloseTo(caught.position, 3)
        await page.mouse.up()
    })

    test("the wheel scrolls one value with the buttons and drag", async ({
        page,
    }) => {
        await open(page)
        const c = await centreOf(page, 3)
        await page.mouse.move(c.x, c.y)
        await page.mouse.wheel(150, 0)
        const s = await rest(page)
        expect(s.position).toBe(4)
    })
})

test.describe("pose: helix", () => {
    test("the grabbed card follows the pointer along the helix", async ({
        page,
    }) => {
        await open(page, "?arrangement=helix")
        const c = await centreOf(page, 3)
        await press(page, c.x + 20, c.y + 10)
        for (const dx of [-40, -80, -120]) {
            await moveTo(page, c.x + 20 + dx, c.y + 10, 3)
        }
        const s = await state(page)
        expect(s.position).toBeGreaterThan(3.3)
        // The pointer only moved sideways, but the curve moves the card
        // down too: the solver finds the nearest point of its path.
        await page.mouse.up()
        expect(Number.isInteger((await rest(page)).position)).toBe(true)
    })

    test("switching arrangement keeps the press and the capture", async ({
        page,
    }) => {
        await open(page)
        const c = await centreOf(page, 3)
        await press(page, c.x, c.y)
        await moveTo(page, c.x - 45, c.y)
        expect((await state(page)).position).toBeCloseTo(3.25, 2)
        await page.evaluate(() => {
            const { layout, helix } = (window as any).example
            layout.set(helix)
        })
        const held = await state(page)
        expect(held.held).toBe(true)
        expect(held.captured).toBe(true)
        // Buttons can't steal the held value.
        await page.evaluate(() => (window as any).example.pages.next())
        expect((await state(page)).position).toBeCloseTo(3.25, 2)
        await moveTo(page, c.x - 90, c.y)
        expect((await state(page)).position).toBeGreaterThan(3.3)
        await page.mouse.up()
        const s = await rest(page)
        expect(Number.isInteger(s.position)).toBe(true)
        expect(s.captured).toBe(false)
    })
})

test.describe("pose: reduced motion", () => {
    test("a release lands without animating", async ({ page }) => {
        await page.emulateMedia({ reducedMotion: "reduce" })
        await open(page)
        const c = await centreOf(page, 3)
        await press(page, c.x, c.y)
        await moveTo(page, c.x - 120, c.y)
        await page.mouse.up()
        await frames(page, 3)
        const s = await state(page)
        expect(s.animating).toBe(false)
        expect(s.position).toBe(4)
    })
})
