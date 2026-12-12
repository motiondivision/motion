import { animate, frame, scopeMotion } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

describe("animate() with transition.reduceMotion", () => {
    test("makes transforms instant and keeps other values animating", async () => {
        const element = document.createElement("div")
        animate(
            element,
            { x: 100, scale: 2, opacity: [1, 0] },
            { duration: 10, reduceMotion: true }
        )
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("translateX(100px) scale(2)")
        expect(Number(element.style.opacity)).toBeGreaterThan(0.5)
    })

    test("applies per value", async () => {
        const element = document.createElement("div")
        animate(
            element,
            { x: 100, y: 100 },
            { duration: 10, y: { duration: 10, reduceMotion: true } }
        )
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toMatch(/translateY\(100px\)/)
        expect(element.style.transform).not.toMatch(/translateX\(100px\)/)
    })

    test("applies to values with a transition of their own", async () => {
        const element = document.createElement("div")
        animate(
            element,
            { x: 100 },
            { reduceMotion: true, x: { duration: 10 } }
        )
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("translateX(100px)")
    })

    test("is inherited from a scopeMotion() transition", async () => {
        const element = document.createElement("div")
        scopeMotion(
            () => {
                animate(element, { x: 100 }, { duration: 10 })
            },
            { transition: { reduceMotion: true } }
        )
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("translateX(100px)")
    })

    test("leaves transforms animating when false", async () => {
        const element = document.createElement("div")
        animate(element, { x: 100 }, { duration: 10, reduceMotion: false })
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).not.toBe("translateX(100px)")
    })
})
