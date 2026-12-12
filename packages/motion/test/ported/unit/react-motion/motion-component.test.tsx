// Ported from packages/framer-motion/src/motion/__tests__/motion-component.test.tsx
import "../../helpers/preload-features"
import { forwardRef } from "react"
import { isMotionComponent, motion, unwrapMotionComponent } from "motion/react"

const CustomComp = forwardRef(() => <div />)

describe("isMotionComponent", () => {
    it("returns true for motion components", () => {
        expect(isMotionComponent(motion.div)).toBe(true)
        expect(isMotionComponent(motion.create(CustomComp))).toBe(true)
    })

    it("returns false for other components", () => {
        expect(isMotionComponent("div")).toBe(false)
        expect(isMotionComponent(CustomComp)).toBe(false)
    })
})

describe("unwrapMotionComponent", () => {
    it("returns the wrapped component for motion components", () => {
        expect(unwrapMotionComponent(motion.div)).toBe("div")
        expect(unwrapMotionComponent(motion.create(CustomComp))).toBe(
            CustomComp
        )
    })

    it("returns undefined for other components", () => {
        expect(unwrapMotionComponent("div")).toBe(undefined)
        expect(unwrapMotionComponent(CustomComp)).toBe(undefined)
    })
})
