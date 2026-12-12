import { animate, frame } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

describe("animate(object) with autoplay: false", () => {
    test("leaves the object's values alone until played", async () => {
        const o = { x: 0, y: "10px" }
        const animation = animate(
            o,
            { x: 1, y: "20px" },
            { autoplay: false, duration: 0.05 }
        )
        await nextFrame()
        await nextFrame()
        expect(o.x).toBe(0)
        expect(o.y).toBe("10px")

        animation.play()
        await animation
        expect(o.x).toBe(1)
        expect(o.y).toBe("20px")
    })
})
