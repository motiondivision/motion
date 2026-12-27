import { time } from "../../../frameloop/sync-time"
import { AnimationPlaybackControlsWithThen } from "../../types"
import { animateElement } from "../element"

const timings: KeyframeAnimationOptions[] = []
const running: AnimationPlaybackControlsWithThen[] = []
const { animate } = Element.prototype

/**
 * The easing and duration WAAPI is given for an opacity animated on an
 * element of its own.
 */
function start(transition: any, from = 0, to = 1) {
    timings.length = 0
    running.push(
        ...animateElement(
            document.createElement("div"),
            { opacity: [from, to] },
            { type: "spring", ...transition }
        )
    )
    const { easing, duration } = timings[timings.length - 1]
    return { easing, duration }
}

const transitions = [
    {},
    { stiffness: 200, damping: 14 },
    { duration: 0.4, bounce: 0.2 },
    { visualDuration: 0.3, bounce: 0.1 },
    { restSpeed: 60 },
    { velocity: 3 },
    { velocity: -3 },
]

describe("springs that start together", () => {
    beforeEach(() => {
        Element.prototype.animate = function (keyframes: any, timing: any) {
            timings.push(timing)
            return {
                cancel() {},
                effect: { setKeyframes() {}, getKeyframes: () => [keyframes] },
            } as any
        }
    })

    afterEach(() => {
        running.forEach((animation) => animation.stop())
        running.length = 0
        Element.prototype.animate = animate
    })

    test("run as they do when they start alone", () => {
        const alone = transitions.map((transition, i) => {
            time.set(1000 + i)
            return start(transition)
        })
        expect(alone[0].easing).toContain("linear(")
        expect(new Set(alone.map(({ easing }) => easing)).size).toBe(
            transitions.length
        )

        time.set(2000)
        for (let i = 0; i < 2; i++) {
            expect(transitions.map((t) => start(t))).toEqual(alone)
        }
    })

    test("have a velocity relative to how far each moves", () => {
        time.set(3000)
        const near = start({ velocity: 2 }, 0, 0.5)
        const far = start({ velocity: 2 }, 0, 1)
        expect(near).not.toEqual(far)
        expect(start({ velocity: 4 }, 0, 1).easing).toBe(near.easing)
        expect(start({ velocity: 2 }, 0, 0.5)).toEqual(near)
    })

    test("leave a custom generator's result alone", () => {
        const next = () => ({ done: true, value: 1 })
        const type = Object.assign(() => ({ calculatedDuration: 100, next }), {
            applyToOptions: () =>
                Object.freeze({ duration: 100, ease: "easeIn" }),
        })
        expect(start({ type })).toEqual({ easing: "ease-in", duration: 100 })
    })
})
