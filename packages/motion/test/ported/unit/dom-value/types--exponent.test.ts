// Ported from packages/motion-dom/src/value/types/__tests__/exponent.test.ts
import { mix, interpolate, transform } from "motion"

/**
 * CSS numbers allow an exponent (css-values-4 #numbers) and JavaScript
 * prints small numbers this way, so 1e-7 must be one number, not 1 and -7.
 */
describe("numbers in exponent notation", () => {
    test("mix complex values (#4072)", () => {
        expect(
            mix(
                "translateX(1e-7px) rotate(10deg)",
                "translateX(100px) rotate(20deg)"
            )(0.5)
        ).toBe("translateX(50px) rotate(15deg)")
    })

    test("interpolate filters (#4072)", () => {
        expect(interpolate([0, 1], ["blur(2.5e-7px)", "blur(4px)"])(0.5)).toBe(
            "blur(2px)"
        )
    })

    test("transform shadows with exponent alpha (#4072)", () => {
        expect(
            transform(
                [0, 1],
                [
                    "0px 1.6e-8px 3.2e-8px rgba(161, 0, 246, 6.4e-10)",
                    "0px 10px 20px rgba(0, 0, 0, 0.4)",
                ]
            )(0.25)
        ).toBe(
            transform(
                [0, 1],
                [
                    "0px 0px 0px rgba(161, 0, 246, 0)",
                    "0px 10px 20px rgba(0, 0, 0, 0.4)",
                ]
            )(0.25)
        )
    })
})
