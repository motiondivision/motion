import { expect, Page, test } from "@playwright/test"

/**
 * A layout spring that inherits velocity runs one extra spring, the
 * response to a start velocity, which each edge takes its share of. These
 * check it starts, ends and clamps like a spring per edge would.
 */
const frames = (page: Page, n = 1) =>
    page.evaluate(async (n) => {
        while (n--) await new Promise(requestAnimationFrame)
    }, n)

test.beforeEach(async ({ page }) => {
    await page.goto("layout/layout-velocity-edges.html")
    await frames(page)
})

test("layout: a spring interrupted during its delay hands on no velocity", async ({
    page,
}) => {
    const { before, after } = await page.evaluate(async () => {
        const { animateLayout } = (window as any).MotionDOM
        const box = document.getElementById("box")!
        const left = () => box.getBoundingClientRect().left
        box.setAttribute("data-layout", "")
        await animateLayout(
            box,
            () => (box.style.marginLeft = "400px"),
            { type: "spring", stiffness: 100, damping: 0.1, delay: 2 }
        )
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        const before = left()
        const controls = await animateLayout(
            box,
            () => (box.style.marginLeft = "200px"),
            { type: "spring", stiffness: 400, damping: 30 }
        )
        controls.pause()
        controls.time = 0.016
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        return { before, after: left() }
    })
    // Still, so it moves towards its target from where it is
    expect(after).toBeGreaterThanOrEqual(before)
    expect(after).toBeLessThan(20)
})

const shared = (
    page: Page,
    flip: boolean
): Promise<{ scale: number; position: number }> =>
    page.evaluate(async (flip) => {
        const { animateLayout, motionValue, styleEffect } = (window as any)
            .MotionDOM
        const container = document.getElementById("container")!
        const html = (x: number, w: number) =>
            `<div data-layout-id="card" style="width:${w}px;height:100px;margin-left:${x}px">Card</div>`
        container.innerHTML = html(300, flip ? 400 : 100)
        await animateLayout(container, () => {})
        const velocity = flip ? 1500 : 5000
        const x = motionValue(-velocity * 0.01)
        styleEffect(container.firstChild, { x })
        x.setWithVelocity(-velocity * 0.01, 0, 10)
        const group = await animateLayout(
            container,
            () => (container.innerHTML = html(50, flip ? 80 : 100)),
            flip
                ? { type: "spring", duration: 0.6, bounce: 0.65 }
                : {
                      type: "spring",
                      stiffness: 400,
                      damping: 30,
                      restDelta: 5,
                      restSpeed: 150,
                  }
        )
        group.pause()
        group.time = flip ? 0.12 : 0.17
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        const card = container.firstChild as HTMLElement
        return {
            scale: new DOMMatrix(getComputedStyle(card).transform).a,
            position: card.getBoundingClientRect().left,
        }
    }, flip)

test("layout: a shrinking shared element never mirrors its contents", async ({
    page,
}) => {
    expect((await shared(page, true)).scale).toBeGreaterThanOrEqual(0)
})

test("layout: rest thresholds apply to each edge's share of the velocity", async ({
    page,
}) => {
    // Where a spring of its own per edge is, with these thresholds
    expect((await shared(page, false)).position).toBeCloseTo(77.98, 1)
})
