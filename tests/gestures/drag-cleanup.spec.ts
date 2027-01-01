import { expect, test } from "@playwright/test"
import { frames } from "./drag-helpers"

/**
 * drag() measures an element without a layout node of its own. These check
 * that stopping it leaves nothing behind, and that a CSS length x stays
 * right while a transform animation runs on the compositor.
 */
test.beforeEach(async ({ page }) => {
    await page.goto("gestures/drag-cleanup.html")
    await frames(page)
})

test("drag: stopping before the first frame cancels its measurement", async ({
    page,
}) => {
    const result = await page.evaluate(async () => {
        const { drag, styleEffect } = (window as any).MotionDOM
        const { animate } = (window as any).Motion
        const nextFrame = () => new Promise(requestAnimationFrame)
        const container = document.getElementById("container")!
        const box = document.getElementById("box")!
        let measures = 0
        drag(box, {
            constraints: container,
            onMeasureConstraints: () => void measures++,
        })()
        for (let i = 0; i < 4; i++) await nextFrame()
        const afterStop = measures

        const animation = animate(box, { x: [0, 50] }, { duration: 10 })
        for (let i = 0; i < 3; i++) await nextFrame()
        container.style.width = "300px"
        for (let i = 0; i < 4; i++) await nextFrame()
        const running = styleEffect.get(box, "x").isAnimating()
        animation.stop()
        return { afterStop, afterResize: measures, running }
    })
    expect(result).toEqual({ afterStop: 0, afterResize: 0, running: true })
})

test("drag: once stopped, animations start from the element's own transform", async ({
    page,
}) => {
    const scale = await page.evaluate(async () => {
        const { drag } = (window as any).MotionDOM
        const { animate } = (window as any).Motion
        const box = document.getElementById("box")!
        drag(box)()
        box.style.transform = "scale(2)"
        const animation = animate(
            box,
            { scale: 3 },
            { duration: 1, ease: "linear", autoplay: false }
        )
        animation.time = 0.5
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
        const value = new DOMMatrix(getComputedStyle(box).transform).a
        animation.stop()
        return value
    })
    expect(scale).toBeCloseTo(2.5, 2)
})

test("drag: starts from a CSS variable x while a rotation runs", async ({
    page,
}) => {
    const value = await page.evaluate(async () => {
        const { drag, motionValue } = (window as any).MotionDOM
        const { animate } = (window as any).Motion
        const box = document.getElementById("box")!
        box.style.setProperty("--offset", "50px")
        const x = motionValue("var(--offset)")
        const stop = drag(box, { axis: "x", x, momentum: false })
        const spin = animate(box, { rotate: [0, 90] }, { duration: 100 })
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
        const send = (type: string, clientX: number) =>
            box.dispatchEvent(
                new PointerEvent(type, {
                    bubbles: true,
                    pointerType: "mouse",
                    pointerId: 1,
                    isPrimary: true,
                    clientX,
                    clientY: 0,
                })
            )
        send("pointerdown", 10)
        send("pointermove", 30)
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        const result = x.get()
        send("pointerup", 30)
        stop()
        spin.stop()
        return result
    })
    expect(value).toBe(70)
})

test("drag: constraints whose element arrives later are watched once a drag starts", async ({
    page,
}) => {
    await page.evaluate(async () => {
        const { drag } = (window as any).MotionDOM
        const nextFrame = () => new Promise(requestAnimationFrame)
        const ref: { current: Element | null } = { current: null }
        const w = window as any
        w.measures = 0
        drag(document.getElementById("box")!, {
            constraints: ref,
            onMeasureConstraints: () => void w.measures++,
        })
        for (let i = 0; i < 3; i++) await nextFrame()
        ref.current = document.getElementById("container")
    })
    await page.mouse.move(50, 50)
    await page.mouse.down()
    await page.mouse.move(60, 50, { steps: 5 })
    await page.mouse.up()
    await frames(page, 3)
    const before = await page.evaluate(() => (window as any).measures)
    await page.evaluate(() => {
        document.getElementById("container")!.style.width = "300px"
    })
    await frames(page, 4)
    const after = await page.evaluate(() => (window as any).measures)
    expect(before).toBeGreaterThan(0)
    expect(after).toBeGreaterThan(before)
})
