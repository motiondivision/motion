import { frame, motionValue, spring } from "motion-dom"
import {
    Easing,
    EasingFunction,
    easeIn,
    easingDefinitionToFunction,
} from "motion-utils"
import { animate } from "../../animate"
import { createAnimationsFromSequence } from "../create"

describe("sequence segment timing", () => {
    const value = motionValue(0)

    test("keeps single-target arrays reusable", () => {
        const target = [100]
        const animation = createAnimationsFromSequence([[value, target]])
        expect(animation.get(value)!.keyframes.default).toEqual([null, 100])
        expect(target).toEqual([100])
    })

    test("repeats independently for every subject without changing the input", () => {
        const a = document.createElement("div")
        const b = document.createElement("div")
        const x = [0, 100]
        const times = [0, 1]
        const animations = createAnimationsFromSequence([
            [[a, b], { x }, { duration: 1, repeat: 1, times }],
        ])

        for (const element of [a, b]) {
            const { keyframes, transition } = animations.get(element)!
            expect(keyframes.x).toEqual([0, 100, 0, 100])
            expect(transition.x.times).toEqual([0, 0.5, 0.5, 1])
        }
        expect(x).toEqual([0, 100])
        expect(times).toEqual([0, 1])
    })

    test("fills missing times evenly from the last supplied offset", () => {
        const times = [0, 0.25]
        const animation = createAnimationsFromSequence([
            [value, [0, 10, 20, 30], { duration: 1, times }],
        ])
        expect(animation.get(value)!.transition.default.times).toEqual([
            0, 0.25, 0.625, 1,
        ])
        expect(times).toEqual([0, 0.25])
    })

    test("respects an instantaneous default duration", () => {
        const animation = createAnimationsFromSequence([[value, 100]], {
            defaultTransition: { duration: 0 },
        })
        expect(animation.get(value)!.transition.default.duration).toBe(0)
    })

    test("interprets default spring durations in seconds", () => {
        const animation = createAnimationsFromSequence(
            [[value, [0, 100]]],
            { defaultTransition: { type: "spring", duration: 1 } },
            undefined,
            { spring }
        )
        expect(animation.get(value)!.transition.default.duration).toBe(1)
    })

    test("a spring holding a value has a finite easing", () => {
        const animation = createAnimationsFromSequence(
            [[value, [1, 1], { type: "spring", duration: 1 }]],
            undefined,
            undefined,
            { spring }
        )
        const { ease, duration } = animation.get(value)!.transition.default
        expect(duration).toBe(1)
        const easing = (ease as Easing[])[0]
        expect(easingDefinitionToFunction(easing)(0.5)).toBe(0.5)
    })

    test("runs function segments in nested sequences", async () => {
        const callback = jest.fn()
        const animation = animate(
            [
                {
                    sequence: [[callback, { duration: 1, ease: "linear" }]],
                    at: 1,
                },
            ],
            { autoplay: false }
        )
        try {
            expect(animation.duration).toBe(2)
            animation.time = 1.5
            await new Promise<void>((resolve) =>
                frame.postRender(() => resolve())
            )
            expect(callback).toHaveBeenLastCalledWith(0.5)
        } finally {
            animation.stop()
        }
    })
})

describe("repeated sequence segments", () => {
    const value = motionValue(0)

    test("keeps a cubic bezier together as one easing", () => {
        const ease = [0.25, 0, 0.25, 1] as const
        const animation = createAnimationsFromSequence([
            [value, [0, 100], { repeat: 1, ease }],
        ])
        const easings = animation.get(value)!.transition.default
            .ease as Easing[]
        expect(easings[0]).toEqual(ease)
        expect(easings[2]).toEqual(ease)
    })

    test("reuses a single easing for every interval, including after a delay", () => {
        const animation = createAnimationsFromSequence([
            [
                value,
                [0, 20, 100],
                { repeat: 1, repeatDelay: 1, ease: "circIn" },
            ],
        ])
        const { ease } = animation.get(value)!.transition.default
        expect((ease as Easing[]).slice(0, 6)).toEqual([
            "circIn",
            "circIn",
            "linear",
            "linear",
            "circIn",
            "circIn",
        ])
    })

    test("reverses asymmetric times on alternate iterations", () => {
        const animation = createAnimationsFromSequence([
            [
                value,
                [0, 20, 100],
                {
                    duration: 1,
                    repeat: 1,
                    repeatType: "reverse",
                    times: [0, 0.25, 1],
                },
            ],
        ])
        expect(animation.get(value)!.transition.default.times).toEqual([
            0, 0.125, 0.5, 0.5, 0.875, 1,
        ])
    })

    test("reverses named easing functions like function easings", () => {
        const animation = createAnimationsFromSequence([
            [
                value,
                [0, 100],
                { repeat: 1, repeatType: "reverse", ease: "easeIn" },
            ],
        ])
        const ease = animation.get(value)!.transition.default
            .ease as EasingFunction[]
        expect(ease[2](0.25)).toBeCloseTo(1 - easeIn(0.75))
    })

    test.each(["ease", "ease-in", "steps(4)"])(
        "leaves the CSS easing %s to the browser on reverse iterations",
        (ease) => {
            const animation = createAnimationsFromSequence([
                [
                    value,
                    [0, 100],
                    {
                        repeat: 1,
                        repeatType: "reverse",
                        ease: ease as Easing,
                    },
                ],
            ])
            expect(animation.get(value)!.transition.default.ease).toEqual([
                ease,
                "linear",
                ease,
                ease,
            ])
        }
    )

    test("holds instantaneous keyframes throughout repeatDelay", () => {
        const animation = createAnimationsFromSequence([
            [value, [0, 100], { duration: 0, repeat: 1, repeatDelay: 0.5 }],
        ])
        const { keyframes, transition } = animation.get(value)!
        expect(transition.default.duration).toBe(0.5)
        expect(keyframes.default).toEqual([0, 100, 100, 0, 100])
        expect(transition.default.times).toEqual([0, 0, 1, 1, 1])
    })

    test("decimal delays keep the last repeat exactly on the timeline boundary", () => {
        const animation = createAnimationsFromSequence([
            [value, [0, 100], { duration: 1, repeat: 3, repeatDelay: 0.1 }],
        ])
        const { keyframes, transition } = animation.get(value)!
        const times = transition.default.times!
        expect(times).toHaveLength(11)
        expect(times[times.length - 1]).toBe(1)
        expect(keyframes.default[10]).toBe(100)
    })
})
