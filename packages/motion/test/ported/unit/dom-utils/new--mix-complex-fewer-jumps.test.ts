import { animate, frame, mix } from "motion"
import { vi } from "vitest"

/**
 * As in Motion 15: a complex value with fewer numbers than the target
 * can't blend into it, so the target shows from the start.
 */
describe("mixing complex values with fewer numbers into more", () => {
    beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}))
    afterEach(() => vi.restoreAllMocks())

    test("the target shows from the start", () => {
        expect(mix("0px", "0px 100px 0px 100px")(0.5)).toBe("0px 100px 0px 100px")
        expect(mix("10px", "20px 30px")(0.5)).toBe("20px 30px")
        expect(mix("10px", "20px 30px")(0)).toBe("10px")
    })

    test("differing functions jump too", () => {
        expect(mix("blur(0px)", "blur(10px) hue-rotate(20deg)")(0.5)).toBe(
            "blur(10px) hue-rotate(20deg)"
        )
    })

    test("animate() on an object", async () => {
        const o = { v: "0px" }
        const animation = animate(
            o,
            { v: "0px 100px 0px 100px" },
            { duration: 1, ease: "linear" }
        )
        animation.pause()
        animation.time = 0.5
        await new Promise((resolve) => frame.postRender(resolve))
        expect(o.v).toBe("0px 100px 0px 100px")
        animation.stop()
    })
})
