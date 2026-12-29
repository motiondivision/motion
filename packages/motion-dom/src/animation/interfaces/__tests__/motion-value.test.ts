import { motionValue } from "../../../value"
import { getElementNode } from "../../animate/element"
import { animateMotionValue } from "../motion-value"
import { animateMotionValueWithPlayback } from "../with-playback"

describe("animateMotionValue", () => {
    it("lets a value opt out of the parent delay with delay: 0", () => {
        const transition = { delay: 1, x: { duration: 1, delay: 0 } }
        const start = animateMotionValueWithPlayback(
            "x",
            motionValue(0),
            100,
            transition
        )
        const animation = start(() => {})!
        expect(animation.iterationDuration).toBe(1)
        animation.stop()
    })

    it("applies from without changing the supplied keyframes", () => {
        const keyframes = [10, 100]
        const start = animateMotionValue("x", motionValue(0), keyframes, {
            from: 30,
        })
        const animation = start(() => {})!
        expect(keyframes).toEqual([10, 100])
        animation.stop()
    })

    it("reads the owner's skip setting each time a synchronous animation starts", () => {
        const owner = Object.assign(
            getElementNode(document.createElement("div")),
            {
                shouldSkipAnimations: false,
            }
        )
        const opacity = owner.getValue("opacity", 0)
        const transition = { isSync: true, duration: 1 }
        const start = animateMotionValue(
            "opacity",
            opacity,
            1,
            transition,
            owner
        )

        opacity.run(start)
        expect(opacity.isAnimating()).toBe(true)

        owner.shouldSkipAnimations = true
        opacity.run(start)
        expect(opacity.isAnimating()).toBe(false)
    })
})
