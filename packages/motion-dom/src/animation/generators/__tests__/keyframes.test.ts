import { easeInOut, easingDefinitionToFunction, noop } from "motion-utils"
import { interpolate } from "../../../utils/interpolate"
import { defaultOffset } from "../../keyframes/offsets/default"
import { convertOffsetToTimes } from "../../keyframes/offsets/time"
import { AnyResolvedKeyframe, KeyframeGenerator } from "../../types"
import { defaultEasing, keyframes } from "../keyframes"

function animateSync(
    animation: KeyframeGenerator<AnyResolvedKeyframe>,
    timeStep = 200,
    round = true
) {
    const output: Array<AnyResolvedKeyframe> = []
    let step = 0
    let done = false

    while (!done) {
        const latest = animation.next(step * timeStep)
        output.push(
            round && typeof latest.value === "number"
                ? Math.round(latest.value)
                : latest.value
        )
        done = latest.done
        step++
    }

    return output
}

const linear = noop

describe("defaultEasing", () => {
    test("returns a default easing array", () => {
        expect(defaultEasing([0, 1], linear)).toEqual([linear])
        expect(defaultEasing([0, 1, 2], linear)).toEqual([linear, linear])
        expect(defaultEasing([0, 1, 2])).toEqual([easeInOut, easeInOut])
    })
})

describe("defaultOffset", () => {
    test("returns a default times array", () => {
        expect(defaultOffset([0, 1])).toEqual([0, 1])
        expect(defaultOffset([0, 1, 2])).toEqual([0, 0.5, 1])
        expect(defaultOffset([0, 1, 2, 3])).toEqual([0, 1 / 3, (1 / 3) * 2, 1])
    })
})

describe("convertOffsetToTimes", () => {
    test("converts offsets to times", () => {
        expect(convertOffsetToTimes([0, 0.5, 1], 500)).toEqual([0, 250, 500])
    })
})

describe("keyframes", () => {
    test("runs a default animation", () => {
        expect(animateSync(keyframes({ keyframes: [0, 100] }), 20)).toEqual([
            0, 1, 4, 8, 15, 23, 33, 44, 56, 67, 77, 85, 92, 96, 99, 100,
        ])
    })

    test("adjusts with duration defined", () => {
        expect(
            animateSync(
                keyframes({ keyframes: [0, 100], duration: 100, ease: linear }),
                20
            )
        ).toEqual([0, 20, 40, 60, 80, 100])
    })

    test("animates through keyframes", () => {
        expect(
            animateSync(
                keyframes({
                    keyframes: [50, 100, -100],
                    duration: 200,
                    ease: linear,
                }),
                20
            )
        ).toEqual([50, 60, 70, 80, 90, 100, 60, 20, -20, -60, -100])
    })

    test("clamps two keyframes to the duration", () => {
        const generator = keyframes({
            keyframes: [0, 100],
            duration: 100,
            ease: linear,
        })
        expect(generator.next(-50).value).toBe(0)
        expect(generator.next(50).value).toBe(50)
        expect(generator.next(50).done).toBe(false)
        expect(generator.next(150).value).toBe(100)
        expect(generator.next(150).done).toBe(true)
    })

    test("two keyframes with a zero duration resolve to the target", () => {
        const generator = keyframes({
            keyframes: [0, 100],
            duration: 0,
            ease: linear,
        })
        expect(generator.next(0)).toEqual({ value: 100, done: true })
    })

    test("two identical keyframes hold the value", () => {
        const generator = keyframes({
            keyframes: ["50%", "50%"] as any,
            duration: 100,
            ease: linear,
        })
        expect(generator.next(50).value).toBe("50%")
        expect(generator.next(150).done).toBe(true)
    })

    test("two keyframes honour times", () => {
        const withDefaultTimes = keyframes({
            keyframes: [0, 100],
            duration: 100,
            ease: linear,
            times: [0, 1],
        })
        expect(withDefaultTimes.next(50).value).toBe(50)

        const withOffsetTimes = keyframes({
            keyframes: [0, 100],
            duration: 100,
            ease: linear,
            times: [0.5, 1],
        })
        expect(withOffsetTimes.next(50).value).toBe(0)
        expect(withOffsetTimes.next(75).value).toBe(50)
    })

    test("two keyframes accept an easing array", () => {
        expect(
            animateSync(
                keyframes({
                    keyframes: [0, 100],
                    duration: 100,
                    ease: [linear],
                }),
                20
            )
        ).toEqual([0, 20, 40, 60, 80, 100])
    })

    /**
     * In production invariant() is a no-op, so an unrecognised easing string
     * (e.g. the CSS "ease" keyword, which WAAPI accepts) resolves to undefined.
     */
    test("pairs without an easing of their own are linear", () => {
        const animation = keyframes({
            keyframes: [0, 0, 0, 100],
            duration: 300,
            ease: ["linear", "easeIn"],
        })
        expect(animation.next(100).value).toBe(0)
        expect(animation.next(225).value).toBe(25)
        expect(animation.next(300).value).toBe(100)
    })

    describe("with an unrecognised easing in production", () => {
        let prodKeyframes: typeof keyframes

        beforeAll(() => {
            const originalEnv = process.env.NODE_ENV
            process.env.NODE_ENV = "production"
            jest.isolateModules(() => {
                prodKeyframes = require("../keyframes").keyframes
            })
            process.env.NODE_ENV = originalEnv
        })

        const expectDefaultEasing = (values: number[], ease: any) =>
            expect(
                animateSync(
                    prodKeyframes({ keyframes: values, duration: 100, ease }),
                    20
                )
            ).toEqual(
                animateSync(
                    prodKeyframes({ keyframes: values, duration: 100 }),
                    20
                )
            )

        test("three keyframes fall back to the default easing", () => {
            expectDefaultEasing([0, 50, 100], "ease")
        })

        test("two keyframes fall back to the default easing", () => {
            expectDefaultEasing([0, 100], "ease")
            expectDefaultEasing([0, 100], "easeOutQuad")
        })
    })

    test("animates unit strings", () => {
        expect(
            animateSync(
                keyframes({
                    keyframes: ["0%", "50%"] as any,
                    duration: 100,
                    ease: linear,
                }),
                20,
                false
            )
        ).toEqual(["0%", "10%", "20%", "30%", "40%", "50%"])
    })

    test("animates colors", () => {
        expect(
            animateSync(
                keyframes({
                    keyframes: ["#fff", "#000"] as any,
                    duration: 100,
                    ease: linear,
                }),
                20,
                false
            )
        ).toEqual([
            "rgba(255, 255, 255, 1)",
            "rgba(228, 228, 228, 1)",
            "rgba(198, 198, 198, 1)",
            "rgba(161, 161, 161, 1)",
            "rgba(114, 114, 114, 1)",
            "rgba(0, 0, 0, 1)",
        ])
    })
})

describe("keyframes that hold, move once, then hold", () => {
    const cases: Array<[string, any[], number[] | undefined, any]> = [
        [
            "numbers",
            [0, 0, 100, 100],
            [0, 0.25, 0.75, 1],
            ["linear", "easeIn", "easeOut"],
        ],
        ["a single easing", [5, 5, -50], [0, 0.4, 1], "easeInOut"],
        [
            "units",
            ["0px", "0px", "100px", "100px"],
            [0, 0.2, 0.6, 1],
            "easeOut",
        ],
        ["colours", ["#f00", "#00f", "#00f"], [0, 0.5, 1], "linear"],
        ["no times", [1, 1, 2, 2], undefined, "easeOut"],
        ["two keyframes", [0, 100], undefined, (p: number) => 0.25 + p / 2],
        [
            "a last pair that moves",
            [0, 0, 100],
            [0, 0.5, 1],
            (p: number) => 0.25 + p / 2,
        ],
        [
            "a first pair that moves",
            [0, 100, 100],
            [0, 0.5, 1],
            (p: number) => 0.25 + p / 2,
        ],
    ]

    test.each(cases)("match interpolate for %s", (_, values, times, ease) => {
        const duration = 1000
        const generator = keyframes({
            keyframes: values,
            times,
            ease,
            duration,
        })
        const easings = Array.isArray(ease)
            ? ease.map(easingDefinitionToFunction)
            : values.slice(1).map(() => easingDefinitionToFunction(ease))
        const expected = interpolate(
            convertOffsetToTimes(times || defaultOffset(values), duration),
            values,
            { ease: easings }
        )

        for (let t = -100; t <= 1100; t += 25) {
            expect(generator.next(t).value).toEqual(expected(t))
        }
        expect(generator.next(999).done).toBe(false)
        expect(generator.next(1000).done).toBe(true)
    })

    test("ends on the final keyframe when there's no progress to read", () => {
        // What a zero-duration animation that repeats forever passes.
        for (const values of [
            [0, 100],
            [0, 50, 100],
        ]) {
            const { next } = keyframes({
                keyframes: values,
                duration: 0,
                ease: "linear",
            })
            expect(next(NaN).value).toBe(100)
        }
    })
})
