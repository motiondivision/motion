import { MotionGlobalConfig } from "motion-utils"
import { motionValue } from "../"
import { animateElement } from "../../animation/animate/element"
import { animateMotionValue } from "../../animation/interfaces/motion-value"
import {
    MotionValueAnimation,
    ValueAnimationTransition,
} from "../../animation/types"
import { styleEffect } from "../../effects/style"
import { frame, frameData } from "../../frameloop"
import { time } from "../../frameloop/sync-time"

describe("motionValue", () => {
    test("change event is type-inferred", () => {
        const value = motionValue(0)

        value.on("change", (latest) => latest / 2)
    })

    test("change event fires when value changes", () => {
        const value = motionValue(0)
        const callback = jest.fn()

        value.on("change", callback)

        expect(callback).not.toHaveBeenCalled()
        value.set(1)
        expect(callback).toHaveBeenCalledTimes(1)
        value.set(1)
        expect(callback).toHaveBeenCalledTimes(1)
    })

    test("Velocity is calculated as zero when value is arbitrarily changed after creation", () => {
        const value = motionValue(0)
        frameData.isProcessing = false

        value.set(100)

        expect(value.getVelocity()).toEqual(0)
    })
})

describe("MotionValue change subscribers", () => {
    async function nextFrame() {
        return new Promise<void>((resolve) => {
            frame.postRender(() => resolve())
        })
    }

    test("a sole subscriber is notified without a SubscriptionManager", () => {
        const value = motionValue(0)
        const callback = jest.fn()

        value.on("change", callback)
        expect(value["events"]?.change).toBeUndefined()

        value.set(1)
        expect(callback).toHaveBeenCalledTimes(1)
        expect(callback.mock.calls[0][0]).toBe(1)
    })

    test("a second subscriber creates a manager and preserves order", () => {
        const value = motionValue(0)
        const calls: string[] = []

        const cancelA = value.on("change", (v) => calls.push(`a:${v}`))
        const cancelB = value.on("change", (v) => calls.push(`b:${v}`))
        expect(value["events"]?.change.getSize()).toBe(2)

        value.set(1)
        expect(calls).toEqual(["a:1", "b:1"])

        cancelA()
        value.set(2)
        expect(calls).toEqual(["a:1", "b:1", "b:2"])

        const cancelC = value.on("change", (v) => calls.push(`c:${v}`))
        cancelB()
        value.set(3)
        expect(calls).toEqual(["a:1", "b:1", "b:2", "c:3"])

        cancelC()
        value.set(4)
        expect(calls).toHaveLength(4)
    })

    test("the slot is reused once its subscriber has unsubscribed", () => {
        const value = motionValue(0)
        const a = jest.fn()
        const b = jest.fn()

        value.on("change", a)()
        value.on("change", b)
        expect(value["events"]?.change).toBeUndefined()

        value.set(1)
        expect(a).not.toHaveBeenCalled()
        expect(b).toHaveBeenCalledTimes(1)
    })

    test("unsubscribing twice is harmless", () => {
        const value = motionValue(0)
        const a = jest.fn()
        const b = jest.fn()

        const cancelA = value.on("change", a)
        value.on("change", b)
        cancelA()
        cancelA()

        value.set(1)
        expect(a).not.toHaveBeenCalled()
        expect(b).toHaveBeenCalledTimes(1)
    })

    test("a subscriber added during the sole subscriber's notification doesn't re-notify it", () => {
        const value = motionValue(0)
        const calls: string[] = []
        const b = (v: number) => calls.push(`b:${v}`)

        value.on("change", (v) => {
            calls.push(`a:${v}`)
            if (v === 1) value.on("change", b)
        })

        value.set(1)
        expect(calls).toEqual(["a:1"])

        value.set(2)
        expect(calls).toEqual(["a:1", "a:2", "b:2"])
    })

    test("dirty notifies subscribers with the current value", () => {
        const value = motionValue(0)
        const callback = jest.fn()

        value.on("change", callback)
        value.dirty()

        expect(callback).toHaveBeenCalledWith(0)
    })

    test("stops the animation when the sole subscriber unsubscribes", async () => {
        const value = motionValue(0)
        const animation = { stop: jest.fn() }
        value.start(() => animation as any)

        const cancel = value.on("change", () => {})
        cancel()

        expect(animation.stop).not.toHaveBeenCalled()
        await nextFrame()
        expect(animation.stop).toHaveBeenCalledTimes(1)
    })

    test("doesn't stop the animation while another subscriber remains", async () => {
        const value = motionValue(0)
        const animation = { stop: jest.fn() }
        value.start(() => animation as any)

        value.on("change", () => {})
        value.on("change", () => {})()

        await nextFrame()
        expect(animation.stop).not.toHaveBeenCalled()
    })

    test("destroy detaches the sole subscriber", () => {
        const value = motionValue(0)
        const callback = jest.fn()

        value.on("change", callback)
        value.destroy()
        value.set(1)

        expect(callback).not.toHaveBeenCalled()
    })
})

describe("MotionValue.jump", () => {
    afterEach(() => {
        delete (Element.prototype as any).animate
        jest.restoreAllMocks()
    })

    /**
     * Stopping a running WAAPI animation writes the value it's showing back
     * into the motion value. That must not override the value jumped to.
     */
    test("ends at the jumped value when stopping a running animation", () => {
        Element.prototype.animate = jest.fn().mockImplementation(() => ({
            cancel: jest.fn(),
            onfinish: null,
            playbackRate: 1,
            currentTime: 300,
            startTime: time.now() - 300,
            playState: "running",
            effect: { getComputedTiming: () => ({ duration: 300 }) },
        }))

        const element = document.createElement("div")
        const onChange = jest.fn()

        animateElement(
            element,
            { opacity: [0, 1] },
            { duration: 0.3, ease: "linear" }
        )
        const value = styleEffect.get(element, "opacity")!
        expect(Element.prototype.animate).toHaveBeenCalled()

        expect(value.isAnimating()).toBe(true)

        value.on("change", onChange)
        value.jump(0)

        expect(value.isAnimating()).toBe(false)
        expect(value.get()).toBe(0)
        expect(onChange.mock.calls.pop()[0]).toBe(0)
        expect(value.getVelocity()).toBe(0)
    })
})

describe("MotionValue.start", () => {
    test("resolves and fires animationComplete when the animation completes", async () => {
        const value = motionValue(0)
        const onStart = jest.fn()
        const onComplete = jest.fn()
        value.on("animationStart", onStart)
        value.on("animationComplete", onComplete)

        let complete: VoidFunction = () => {}
        const animation = { stop: jest.fn() }
        const promise = value.start((resolve) => {
            complete = resolve
            return animation as any
        })

        expect(onStart).toHaveBeenCalledTimes(1)
        expect(value.isAnimating()).toBe(true)
        expect(value.animation).toBe(animation)

        complete()

        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(value.isAnimating()).toBe(false)
        await promise
    })

    test("handles animations that complete synchronously", async () => {
        const value = motionValue(0)
        const onComplete = jest.fn()
        value.on("animationComplete", onComplete)

        const promise = value.start((resolve) => {
            resolve()
            return { stop: () => {} } as any
        })

        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(value.isAnimating()).toBe(false)
        await promise
    })

    test("a stale completion doesn't clear a newer animation", async () => {
        const value = motionValue(0)

        let completeFirst: VoidFunction = () => {}
        const first = { stop: jest.fn() }
        value.start((resolve) => {
            completeFirst = resolve
            return first as any
        })

        const second = { stop: jest.fn() }
        value.start(() => second as any)
        expect(first.stop).toHaveBeenCalledTimes(1)

        completeFirst()

        expect(value.animation).toBe(second)
        expect(value.isAnimating()).toBe(true)
    })

    test("an animation that completes inside stop() doesn't clear the next animation", async () => {
        const value = motionValue(0)

        let completeFirst: VoidFunction = () => {}
        value.start((resolve) => {
            completeFirst = resolve
            return { stop: () => completeFirst() } as any
        })

        const second = { stop: jest.fn() }
        value.start(() => second as any)
        await Promise.resolve()
        await Promise.resolve()

        expect(value.animation).toBe(second)
        value.stop()
        expect(second.stop).toHaveBeenCalledTimes(1)
    })

    test("an animation started from onComplete isn't cleared by the one that finished", async () => {
        const value = motionValue(0)
        const onComplete = jest.fn()
        value.on("animationComplete", onComplete)

        let second: MotionValueAnimation | undefined
        const transition: ValueAnimationTransition = {
            type: "tween",
            duration: 0.02,
            onComplete: () => {
                value.start(
                    animateMotionValue("x", value, 200, { duration: 1 })
                )
                second = value.animation
            },
        }

        await new Promise<void>((resolve) => {
            value.start(animateMotionValue("x", value, 100, transition))
            /**
             * The completion used to clear the value's animation a
             * microtask later, so check after the frame has finished.
             */
            value.on("animationComplete", () =>
                frame.postRender(() => resolve())
            )
        })

        expect(second).toBeDefined()
        expect(value.animation).toBe(second)
        expect(value.isAnimating()).toBe(true)
        expect(onComplete).toHaveBeenCalledTimes(1)
        value.stop()
    })
})

describe("MotionValue velocity calculations", () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
    })

    test("Velocity is correct when value changes each animation frame", () => {
        const value = motionValue(0)

        frameData.isProcessing = true
        time.set(0)
        value.set(0)
        time.set(10)
        value.set(1)
        expect(value.getVelocity()).toEqual(100)
        frameData.isProcessing = false
    })

    test("Velocity is correct when values have units, or mix numbers and strings", () => {
        const value = motionValue<number | string>("0px")

        frameData.isProcessing = true
        time.set(0)
        value.set("0px")
        time.set(10)
        value.set("1px")
        expect(value.getVelocity()).toEqual(100)
        time.set(20)
        value.set(3)
        expect(value.getVelocity()).toEqual(200)
        time.set(30)
        value.set("auto")
        expect(value.getVelocity()).toEqual(NaN)
        frameData.isProcessing = false
    })

    test("Velocity is correct when value changes twice within one frame", () => {
        time.set(0)
        const value = motionValue(0)

        frameData.isProcessing = true

        value.set(0)
        time.set(10)
        value.set(1)
        expect(value.getVelocity()).toEqual(100)
        value.set(2)
        expect(value.getVelocity()).toEqual(200)

        frameData.isProcessing = false
    })

    test("Velocity is capped to the last estimated frame when value hasn't been updated in a long time, and is then updated", () => {
        const value = motionValue(0)
        frameData.isProcessing = true

        value.set(0)
        time.set(10)
        value.set(1)
        time.set(1000)
        value.set(2)

        expect(Math.round(value.getVelocity())).toEqual(33)

        frameData.isProcessing = false
    })

    test("Velocity is capped to the last estimated frame when value hasn't been updated in a long time, and is then updated outside frameloop", async () => {
        const value = motionValue(0)

        frameData.isProcessing = true

        value.set(0)
        time.set(10)
        value.set(1)
        frameData.isProcessing = false
        time.set(1000)
        value.set(2)

        expect(Math.round(value.getVelocity())).toEqual(33)
    })

    test("Velocity is capped to the last estimated frame when value hasn't been updated in a long time, and is then double updated outside frameloop", async () => {
        const value = motionValue(0)

        frameData.isProcessing = true

        value.set(0)
        time.set(10)
        value.set(1)
        frameData.isProcessing = false
        time.set(1000)
        value.set(2)
        value.set(3)

        expect(Math.round(value.getVelocity())).toEqual(67)
    })

    test("Velocity is zero when queried a long time after the previous set", async () => {
        const value = motionValue(0)

        frameData.isProcessing = true

        value.set(0)
        time.set(10)
        value.set(1)
        frameData.isProcessing = false

        time.set(1000)

        expect(Math.round(value.getVelocity())).toEqual(0)
    })

    test("Velocity is correctly calculated after being set with setWithVelocity", async () => {
        const value = motionValue(0)
        value.set(100)
        value.setWithVelocity(200, 100, 10)
        expect(Math.round(value.getVelocity())).toBe(-10000)
    })

    test("Velocity can be measured even if initialised with undefined", async () => {
        const value = motionValue<undefined | number>(undefined)
        expect((value as any).canTrackVelocity).toBe(null)
        value.set(1)
        expect((value as any).canTrackVelocity).toBe(true)

        const value2 = motionValue<undefined | string>(undefined)
        value2.set("test")
        expect((value2 as any).canTrackVelocity).toBe(false)
    })
})
