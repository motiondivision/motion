// Ported from packages/motion-dom/src/value/utils/__tests__/is-motion-value.test.ts
import { motionValue, isMotionValue } from "motion"

describe("isMotionValue", () => {
    test("correctly detects motion values", () => {
        expect(isMotionValue(motionValue(0))).toBe(true)
        expect(isMotionValue(undefined)).toBe(false)
        expect(isMotionValue("a")).toBe(false)
        expect(isMotionValue(null)).toBe(false)
        expect(isMotionValue(0)).toBe(false)
    })
})
