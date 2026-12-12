import { animate, frame, mix } from "motion"

describe("mixing complex values with fewer numbers into more", () => {
    test("missing numbers start from the origin's numbers", () => {
        expect(mix("0px", "0px 100px 0px 100px")(0.5)).toBe("0px 50px 0px 50px")
        expect(mix("10px", "20px 30px")(0.5)).toBe("15px 20px")
    })

    test("differing functions still jump", () => {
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
        expect(o.v).toBe("0px 50px 0px 50px")
        animation.stop()
    })
})
