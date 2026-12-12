/**
 * Motion+ contract: MotionValue internals, JSAnimation, GroupAnimation,
 * animateMotionValue (S50 A.5, C.6, C.7, C.9, C.10). Acceptance tests #26
 * and #29.
 */
import {
    animate,
    animateMotionValue,
    flushKeyframeResolvers,
    GroupAnimation,
    JSAnimation,
    MotionGlobalConfig,
    motionValue,
} from "motion"
import { JSAnimation as ReactJSAnimation } from "motion/react"
import { manualTiming, step } from "./step"

manualTiming()

describe("MotionValue", () => {
    test("#26 start() with a JSAnimation", async () => {
        const v = motionValue(0)
        const complete = vi.fn()
        const start = vi.fn()
        v.on("animationComplete", complete)
        v.on("animationStart", start)
        v.start(
            (done) =>
                new JSAnimation({
                    keyframes: [0, 10],
                    duration: 100,
                    ease: "linear",
                    onUpdate: (x: number) => v.set(x),
                    onComplete: done,
                }) as any
        )
        expect(v.isAnimating()).toBe(true)
        expect(start).toHaveBeenCalledTimes(1)
        expect(v.animation).toBeDefined()
        await step(150)
        expect(v.get()).toBe(10)
        expect(v.isAnimating()).toBe(false)
        expect(complete).toHaveBeenCalledTimes(1)
        expect(v.animation).toBeUndefined()
    })

    test("C.6 stop() and jump() stop the stored animation", async () => {
        const v = motionValue(0)
        const cancel = vi.fn()
        v.on("animationCancel", cancel)
        animate(v, 100, { duration: 1, ease: "linear" })
        await step(100)
        expect(v.isAnimating()).toBe(true)
        v.stop()
        expect(v.isAnimating()).toBe(false)
        expect(cancel).toHaveBeenCalledTimes(1)
        const stoppedAt = v.get()
        await step(100)
        expect(v.get()).toBe(stoppedAt)

        animate(v, 0, { duration: 1 })
        await step(50)
        v.jump(42)
        expect(v.isAnimating()).toBe(false)
        expect(v.get()).toBe(42)
        expect(v.getVelocity()).toBe(0)
        await step(100)
        expect(v.get()).toBe(42)
    })

    test("#29 attach() redirects set(); stop() and jump()", () => {
        const v = motionValue(0)
        const stop = vi.fn()
        v.attach((x: number, set: (v: number) => void) => set(x * 2), stop)
        v.set(5)
        expect(v.get()).toBe(10)
        v.stop()
        expect(stop).toHaveBeenCalled()
        v.jump(3)
        expect(v.get()).toBe(3)
    })

    test("C.6 attach() notifies change subscribers through set", () => {
        const v = motionValue(0)
        const change = vi.fn()
        v.on("change", change)
        let pending: ((v: number) => void) | undefined
        v.attach(
            (_x: number, set: (v: number) => void) => (pending = set),
            () => {}
        )
        v.set(5)
        expect(v.get()).toBe(0)
        expect(change).not.toHaveBeenCalled()
        pending!(7)
        expect(v.get()).toBe(7)
        expect(change).toHaveBeenCalledWith(7)
    })

    test("C.6 prev is undefined until the first change", () => {
        const v = motionValue(0)
        expect(v.prev).toBeUndefined()
        v.set(1)
        expect(v.prev).toBeDefined()
        const w = motionValue(0)
        w.jump(2)
        expect(w.prev).toBeDefined()
    })

    test("C.6 owner is writable and readable", () => {
        const v = motionValue(0)
        const owner = { current: undefined, getProps: () => ({}) }
        ;(v as any).owner = owner
        expect((v as any).owner).toBe(owner)
    })

    test("§16 jump notifies change subscribers", () => {
        const v = motionValue(0)
        const change = vi.fn()
        v.on("change", change)
        v.jump(5)
        expect(change).toHaveBeenCalledWith(5)
    })

    test("§14 motionValue() needs no DOM; destroy() removes listeners", () => {
        const v = motionValue("a")
        const change = vi.fn()
        v.on("change", change)
        v.destroy()
        v.set("b")
        expect(change).not.toHaveBeenCalled()
    })
})

describe("JSAnimation", () => {
    test("is the same class from motion/react", () => {
        expect(ReactJSAnimation).toBe(JSAnimation)
    })

    test("C.7 tween in ms, autoplay, onUpdate, onComplete, then", async () => {
        const updates: number[] = []
        const order: string[] = []
        const a = new JSAnimation({
            keyframes: [0, 100],
            duration: 200,
            ease: "linear",
            onUpdate: (x: number) => updates.push(x),
            onComplete: () => order.push("complete"),
        })
        a.then(() => order.push("then"))
        await step(100)
        const mid = updates[updates.length - 1]
        expect(mid).toBeGreaterThan(30)
        expect(mid).toBeLessThan(70)
        await step(200)
        expect(updates[updates.length - 1]).toBe(100)
        expect(order).toEqual(["complete", "then"])
    })

    test("C.7 delay is in ms", async () => {
        const updates: number[] = []
        new JSAnimation({
            keyframes: [0, 100],
            duration: 100,
            delay: 100,
            ease: "linear",
            onUpdate: (x: number) => updates.push(x),
        })
        await step(80)
        expect(updates.every((x) => x === 0)).toBe(true)
        await step(200)
        expect(updates[updates.length - 1]).toBe(100)
    })

    test("§73 stop() leaves the value and never completes again", async () => {
        const onComplete = vi.fn()
        let latest = 0
        const a = new JSAnimation({
            keyframes: [0, 100],
            duration: 200,
            ease: "linear",
            onUpdate: (x: number) => (latest = x),
            onComplete,
        })
        await step(100)
        a.stop()
        const stoppedAt = latest
        await step(200)
        expect(latest).toBe(stoppedAt)
        expect(onComplete).not.toHaveBeenCalled()
    })

    test("C.7 spring with velocity and user options", async () => {
        let latest = 0
        const onComplete = vi.fn()
        new JSAnimation({
            keyframes: [0, 100],
            type: "spring",
            stiffness: 200,
            damping: 40,
            velocity: 500,
            onUpdate: (x: number) => (latest = x),
            onComplete,
        } as any)
        await step(3000)
        expect(latest).toBe(100)
        expect(onComplete).toHaveBeenCalledTimes(1)
    })

    test("§72 inertia with modifyTarget ends exactly at the target", async () => {
        let latest = 0
        new JSAnimation({
            keyframes: [0, 0.5],
            type: "inertia",
            velocity: 800,
            power: 0.8,
            timeConstant: 750,
            bounceStiffness: 200,
            bounceDamping: 40,
            modifyTarget: () => 300,
            onUpdate: (x: number) => (latest = x),
        } as any)
        await step(6000)
        expect(latest).toBe(300)
    })
})

describe("GroupAnimation", () => {
    test("§77 forwards controls; empty group finishes", async () => {
        const a = new JSAnimation({ keyframes: [0, 1], duration: 1000 })
        const b = new JSAnimation({ keyframes: [0, 1], duration: 2000 })
        const group = new GroupAnimation([a, b])
        group.pause()
        expect(a.state).toBe("paused")
        expect(b.state).toBe("paused")
        group.time = 0.5
        expect(a.time).toBeCloseTo(0.5)
        expect(b.time).toBeCloseTo(0.5)
        expect(group.duration).toBe(2)
        group.stop()

        const done = vi.fn()
        new GroupAnimation([]).finished.then(done)
        await Promise.resolve()
        await Promise.resolve()
        expect(done).toHaveBeenCalled()
    })
})

describe("animateMotionValue", () => {
    test("§78 returns a start function for value.start(), seconds, main thread", async () => {
        const v = motionValue(1)
        const complete = vi.fn()
        v.on("animationComplete", complete)
        v.start(
            animateMotionValue("layout", v, 0, {
                duration: 0.45,
                ease: [0.4, 0, 0.1, 1],
            }) as any
        )
        expect(v.isAnimating()).toBe(true)
        await step(200)
        expect(v.get()).toBeGreaterThan(0)
        expect(v.get()).toBeLessThan(1)
        await step(400)
        expect(v.get()).toBe(0)
        expect(v.isAnimating()).toBe(false)
        expect(complete).toHaveBeenCalledTimes(1)
    })

    test("§78 skipAnimations applies", async () => {
        const v = motionValue(1)
        MotionGlobalConfig.skipAnimations = true
        try {
            v.start(animateMotionValue("layout", v, 0, { duration: 10 }) as any)
            await step(50)
            expect(v.get()).toBe(0)
        } finally {
            MotionGlobalConfig.skipAnimations = false
        }
    })

    test("§79 flushKeyframeResolvers with nothing pending does nothing", () => {
        expect(() => flushKeyframeResolvers()).not.toThrow()
    })

    test("§69 isAnimating() is true for animate(value)", async () => {
        const v = motionValue(0)
        animate(v, 1, { duration: 0.2 })
        expect(v.isAnimating()).toBe(true)
        await step(400)
        expect(v.isAnimating()).toBe(false)
    })
})
