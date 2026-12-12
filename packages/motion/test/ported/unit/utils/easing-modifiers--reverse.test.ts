// Ported from packages/motion-utils/src/easing/modifiers/__tests__/reverse.test.ts
import { reverseEasing, easeOut } from "motion"

describe("reverseEasing", () => {
    test("correctly reverses an easing curve", () => {
        expect(reverseEasing(easeOut)(0.25)).toEqual(1 - easeOut(0.75))
    })
})
