import { MotionGlobalConfig } from "motion-utils"
import { drag } from ".."
import { processFrame } from "../../../frameloop/process-frame"
import { time } from "../../../frameloop/sync-time"
import { motionValue } from "../../../value"
import { createElement, deferred, gesture, nextFrame, pointer } from "./utils"

let stop: VoidFunction

afterEach(() => {
    stop?.()
    document.body.innerHTML = ""
})

test("drag releases a numeric value and settles after completion", async () => {
    const element = createElement()
    const x = motionValue(0)
    const settled = deferred()
    const events: string[] = []
    x.on("animationStart", () => events.push("start"))
    x.on("animationComplete", () => events.push("complete"))
    stop = drag(element, {
        axis: "x",
        x,
        momentum: false,
        transition: { modifyTarget: () => 80, timeConstant: 10 },
        onTransitionEnd: () => {
            events.push("settled")
            settled.resolve()
        },
    })

    const pointer = await gesture(element).to(40, 0)
    pointer.end()
    expect(x.isAnimating()).toBe(true)
    await settled.promise
    expect(x.get()).toBe(80)
    expect(x.isAnimating()).toBe(false)
    expect(events).toEqual(["start", "complete", "settled"])
})

test("stopping the release handle clears an external value without settling", async () => {
    const element = createElement()
    const x = motionValue(0)
    const onTransitionEnd = jest.fn()
    stop = drag(element, {
        axis: "x",
        x,
        transition: { modifyTarget: () => 80 },
        onTransitionEnd,
    })

    const pointer = await gesture(element).to(40, 0)
    pointer.end()
    x.animation!.stop()
    await nextFrame()
    expect(x.isAnimating()).toBe(false)
    expect(x.get()).toBe(40)
    expect(onTransitionEnd).not.toHaveBeenCalled()
})

test("an inspector can pause and resume a release", async () => {
    const element = createElement()
    const x = motionValue(0)
    stop = drag(element, { axis: "x", x })
    const pointer = await gesture(element).to(40, 0)
    const inspect = jest.fn()
    const host = globalThis as typeof globalThis & {
        __MOTION_INSPECT__?: typeof inspect
    }
    host.__MOTION_INSPECT__ = inspect
    try {
        pointer.end()
        await nextFrame()
        const [{ animation, options }] = inspect.mock.calls[0]
        expect(options.name).toBe("x")
        expect(animation).toBe(x.animation)
        animation.pause()
        expect(animation.state).toBe("paused")
        animation.play()
        expect(animation.state).toBe("running")
    } finally {
        delete host.__MOTION_INSPECT__
    }
})

test("grabbing a release between frames catches up its position and velocity", () => {
    const element = createElement()
    const x = motionValue(0)
    const onComplete = jest.fn()
    x.on("animationComplete", onComplete)
    stop = drag(element, {
        axis: "x",
        x,
        momentum: false,
        transition: { modifyTarget: () => 200, timeConstant: 100 },
    })

    pointer(element, "pointerdown")
    pointer(document.body, "pointermove", 100)
    processFrame(0)
    pointer(element, "pointerup", 100)
    for (const t of [16, 32, 48]) processFrame(t)

    time.set(60)
    pointer(element, "pointerdown")

    const at = (t: number) => 200 - 100 * Math.exp(-t / 100)
    expect(x.get()).toBeCloseTo(at(60))
    // The catch-up sample replaces the one at 48ms, preserving the 32ms baseline.
    expect(x.getVelocity()).toBeCloseTo(((at(60) - at(32)) * 1000) / 28)
    expect(x.isAnimating()).toBe(false)
    expect(onComplete).not.toHaveBeenCalled()
})

test.each(["skipAnimations", "instantAnimations"] as const)(
    "drag honors %s on release",
    async (key) => {
        const element = createElement()
        const x = motionValue(0)
        const settled = deferred()
        stop = drag(element, {
            axis: "x",
            x,
            onTransitionEnd: () => settled.resolve(),
        })
        const pointer = await gesture(element).to(40, 0)
        expect(x.get()).toBe(40)
        const previous = MotionGlobalConfig[key]
        try {
            MotionGlobalConfig[key] = true
            pointer.end()
            await nextFrame()
            expect(x.get()).toBe(0)
            expect(x.isAnimating()).toBe(false)
            await settled.promise
        } finally {
            MotionGlobalConfig[key] = previous
        }
    }
)
