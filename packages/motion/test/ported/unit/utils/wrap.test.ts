// Ported from packages/motion-utils/src/__tests__/wrap.test.ts
import { wrap } from "motion"

test("wrap", () => {
    expect(wrap(-100, 100, -100)).toBe(-100)
    expect(wrap(-100, 100, 0)).toBe(0)
    expect(wrap(-100, 100, -200)).toBe(0)
    expect(wrap(-100, 100, 101)).toBe(-99)
})
