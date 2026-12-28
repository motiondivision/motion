import { expect, test } from "@playwright/test"

/**
 * point() in dev/html/public/playwright/geometry/point.html. Each case
 * compares the point with where the browser draws a probe or marker.
 */

async function run(page: any, name: string) {
    await page.goto("geometry/point.html")
    await page.waitForFunction(() => (window as any).ready)
    return page.evaluate((n: string) => (window as any).cases[n](), name)
}

const within = (value: number, by = 0.5, label = "") =>
    expect(value, label).toBeLessThan(by)

test("plain layout, borders and scrolling", async ({ page }) => {
    const { first, scrolled } = await run(page, "plain")
    within(first, 0.5, "first")
    within(scrolled, 0.5, "scrolled")
})

test("2D transforms on the element, an ancestor, and a static child", async ({
    page,
}) => {
    const r = await run(page, "transformed")
    within(r.element, 0.5, "element")
    within(r.static, 0.5, "static")
})

test("3D turns under a perspective", async ({ page }) => {
    const r = await run(page, "perspective")
    for (const k in r) within(r[k], 0.5, k)
})

test("relativeTo a rotated, scaled overlay", async ({ page }) => {
    within(await run(page, "overlay"), 0.5)
})

test("follows JS animations of the element and an ancestor every frame", async ({
    page,
}) => {
    within(await run(page, "animated"), 0.5)
})

test("posed items: declared in the parent, followed during animatePose", async ({
    page,
}) => {
    const r = await run(page, "posed")
    within(r.before.local, 0.5, "local")
    within(r.before.viewport, 0.5, "viewport")
    within(r.during, 0.5, "during")
    within(r.localAfter, 0.5, "local after")
})

test("an element laid out inside a posed item", async ({ page }) => {
    within(await run(page, "insidePosed"), 0.5)
})

test("a hidden posed item has no point", async ({ page }) => {
    const [shown, hidden] = await run(page, "hidden")
    expect(shown).not.toBeNull()
    expect(hidden).toBeNull()
})

test("progress along an SVG path, through CSS 3D and a viewBox", async ({
    page,
}) => {
    const r = await run(page, "svg")
    within(r.first, 0.5, "first")
    within(r.moved, 0.5, "moved")
    within(r.user, 0.01, "user units")
})

test("follows a morphing path", async ({ page }) => {
    within(await run(page, "morph"), 0.5)
})

test("a path without d has no point until it's drawn", async ({ page }) => {
    const { before, after } = await run(page, "emptyPath")
    expect(before).toBeNull()
    expect(after.x).toBeCloseTo(150, 1)
    expect(after.y).toBeCloseTo(50, 1)
})

test("follows animateLayout() every frame", async ({ page }) => {
    const { error, moved, remaining } = await run(page, "layoutAnimation")
    expect(moved, "has moved").toBeGreaterThan(5)
    expect(remaining, "is not yet at its new layout").toBeGreaterThan(5)
    within(error, 0.5)
})

test("adds nothing to the DOM, and destroy() stops following", async ({
    page,
}) => {
    const { during, moved } = await run(page, "cleanup")
    expect(during).toBe(0)
    expect(moved).toBe(0)
})
