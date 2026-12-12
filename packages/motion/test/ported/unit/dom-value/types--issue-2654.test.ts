// Ported from packages/motion-dom/src/value/types/__tests__/issue-2654.test.ts
import { mix as mixComplex } from "motion"

/**
 * #2654: the "3" in "matrix3d" is tokenised as a number, so it gets
 * zeroed or interpolated along with the real values, producing invalid
 * transforms like "matrix0d(...)" or "matrix2.99999d(...)".
 */
const MATRIX =
    "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)"

describe("function names containing digits", () => {

    test("mixes translate3d values", () => {
        expect(
            mixComplex(
                "translate3d(0px, 0px, 0px) rotate3d(0, 0, 1, 0deg)",
                "translate3d(10px, -20px, 30px) rotate3d(0, 0, 1, 90deg)"
            )(0.5)
        ).toBe("translate3d(5px, -10px, 15px) rotate3d(0, 0, 1, 45deg)")
    })
})
