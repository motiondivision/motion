import { getElementNode } from "../../animate/element"
import { animateMotionValue } from "../motion-value"

describe("animateMotionValue", () => {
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
