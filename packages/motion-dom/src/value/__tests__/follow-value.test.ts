import { MotionGlobalConfig } from "motion-utils"
import { keyframes } from "../../animation/generators/keyframes"
import { stepFrames, withManualFrames } from "../../frameloop/__tests__/utils"
import { followValue } from "../follow-value"

describe("numeric follower tweens", () => {
    withManualFrames()

    test.each(["tween", "keyframes"] as const)(
        "%s keeps the supplied offsets, easing and unit when retargeted",
        async (type) => {
            const value = followValue<string>("0px", {
                type,
                duration: 100,
                ease: [(t) => t * t],
                times: [0.25, 0.75],
            })
            value.set("100px")
            await stepFrames(50)
            expect(value.get()).toBe("25px")
            value.set("200px")
            await stepFrames(10)
            expect(parseFloat(value.get())).toBeCloseTo(49)
            await stepFrames(100)
            expect(value.get()).toBe("200px")
            expect(value.isAnimating()).toBe(false)
        }
    )

    test("uses the configured mixer on the two numeric endpoints", async () => {
        const previous = MotionGlobalConfig.mix
        const mix = jest.fn((from, to) => (p: number) => p < 1 ? from : to)
        MotionGlobalConfig.mix = mix
        try {
            const value = followValue<number>(0, {
                type: "tween",
                duration: 50,
            })
            value.set(100)
            await stepFrames(25)
            expect(mix).toHaveBeenCalledWith(0, 100)
            expect(value.get()).toBe(0)
            await stepFrames(25)
            expect(value.get()).toBe(100)
        } finally {
            MotionGlobalConfig.mix = previous
        }
    })

    test("still accepts a custom generator and a zero duration", async () => {
        const generate = jest.fn(keyframes)
        const value = followValue<number>(10, { type: generate, duration: 0 })
        value.set(20)
        await stepFrames(10)
        expect(generate).toHaveBeenCalledTimes(1)
        expect(value.get()).toBe(20)
    })
})
