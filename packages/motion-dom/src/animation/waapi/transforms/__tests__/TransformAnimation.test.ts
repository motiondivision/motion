import {
    animateElement as animate,
    getElementNode,
} from "../../../animate/element"
import { animateSingleValue } from "../../../animate/single-value"
import { animateMotionValue } from "../../../interfaces/motion-value"
import { ValueTrack } from "../../../MultiValueAnimation"
import * as groups from "../groups"
import { repaintLimit } from "../groups"
import { cancelFrame, frame } from "../../../../frameloop"
import { time } from "../../../../frameloop/sync-time"
import { styleEffect } from "../../../../effects/style"
import { motionValue } from "../../../../value"
import { supportsFlags } from "../../../../utils/supports/flags"
import { supportTimelines } from "../../../animate/attach-timeline"
import { MultiValueRef } from "../../../animate/effects"
import * as buildTransform from "../../../../render/html/utils/build-transform"

/**
 * The code that attaches a timeline loads this, as a Timeline does.
 */
supportTimelines()

/**
 * JSDOM has no WAAPI, so record the animations created with
 * Element.animate() or the Animation and KeyframeEffect constructors.
 */
interface MockAnimation {
    element: Element
    keyframes: { transform: string[] } | null
    options: KeyframeAnimationOptions
    startTime: number | null
    currentTime: number | null
    playbackRate: number
    playState: string
    onfinish: (() => void) | null
    cancel: jest.Mock
    pause: jest.Mock
    play: jest.Mock
    timeline?: unknown
    updatePlaybackRate: jest.Mock
    effect: {
        getKeyframes(): Keyframe[]
        setKeyframes(keyframes: Keyframe[]): void
        updateTiming: jest.Mock
        getComputedTiming(): ComputedEffectTiming
    }
}

let animations: MockAnimation[] = []

/**
 * readyTime is when the animation's last play() or pause() became ready.
 * WebKit keeps it even once setting startTime or currentTime has finished
 * that play or pause, and uses it for the next updatePlaybackRate().
 */
const createAnimation = (
    element: Element,
    keyframes: MockAnimation["keyframes"],
    options: any,
    readyTime?: number
) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let startTime: number | null = null
    let heldTime: number | null = null

    /**
     * Finish at the end of the (finite) animation, like WAAPI.
     */
    const setStartTime = (value: number | null) => {
        heldTime = value === null ? animation.currentTime : null
        animation.playState = value === null ? "paused" : "running"
        startTime = value
        clearTimeout(timer)
        const { duration, iterations = 1 } = options
        const { playbackRate } = animation
        /**
         * At a rate of 0 it never ends.
         */
        if (value === null || iterations === Infinity || !playbackRate) return
        /**
         * Played backwards, it finishes when it gets back to 0.
         */
        const end =
            playbackRate < 0
                ? value
                : value +
                  ((options.delay || 0) +
                      duration * iterations +
                      (options.endDelay || 0)) /
                      playbackRate
        timer = setTimeout(
            () => animation.onfinish?.(),
            Math.max(0, end - performance.now())
        )
    }

    const animation: MockAnimation = {
        element,
        keyframes,
        options,
        playbackRate: 1,
        playState: "running",
        onfinish: null,
        get currentTime() {
            if (heldTime !== null || startTime === null) {
                return heldTime
            }
            return (performance.now() - startTime) * animation.playbackRate
        },
        set currentTime(value) {
            heldTime = value
        },
        get startTime() {
            return startTime
        },
        set startTime(value) {
            setStartTime(value)
        },
        /**
         * Keyframes as WAAPI lists them, one object per offset.
         */
        effect: {
            getKeyframes() {
                const frames: any = animation.keyframes || {}
                const props = Object.keys(frames).filter(
                    (key) => key !== "offset" && key !== "easing"
                )
                return (frames[props[0]] || []).map((_: unknown, i: number) =>
                    Object.fromEntries(
                        props.map((key) => [key, frames[key][i]])
                    )
                )
            },
            setKeyframes(list: Keyframe[] | PropertyIndexedKeyframes) {
                if (!Array.isArray(list)) {
                    animation.keyframes = { ...list } as any
                    return
                }
                const frames: any = {}
                list.forEach((keyframe) => {
                    for (const key in keyframe) {
                        ;(frames[key] ||= []).push((keyframe as any)[key])
                    }
                })
                animation.keyframes = frames
            },
            updateTiming: jest.fn(),
            getComputedTiming: () => ({}),
        },
        cancel: jest.fn(() => clearTimeout(timer)),
        play: jest.fn(),
        pause: jest.fn(() => {
            clearTimeout(timer)
            animation.playState = "paused"
            readyTime = performance.now()
        }),
        /**
         * Keep the current time at the ready time, as the spec does.
         */
        updatePlaybackRate: jest.fn((rate: number) => {
            const ready = readyTime ?? performance.now()
            const time = (ready - startTime!) * animation.playbackRate
            animation.playbackRate = rate
            setStartTime(ready - time / rate)
        }),
    }
    animations.push(animation)
    return animation
}

beforeAll(() => {
    Object.defineProperty(Element.prototype, "animate", {
        configurable: true,
        writable: true,
        value(
            this: Element,
            keyframes: MockAnimation["keyframes"],
            options: any
        ) {
            return createAnimation(this, keyframes, options, performance.now())
        },
    })

    const global = globalThis as any
    global.KeyframeEffect = class {
        constructor(
            public target: Element,
            public keyframes: MockAnimation["keyframes"],
            public options: any
        ) {}
    }
    global.Animation = class {
        constructor(effect: any) {
            return createAnimation(
                effect.target,
                effect.keyframes,
                effect.options
            )
        }
    }
})

afterAll(() => {
    delete (Element.prototype as any).animate
    delete (globalThis as any).KeyframeEffect
    delete (globalThis as any).Animation
})

beforeEach(() => {
    animations = []
})

/**
 * Compositor layers are counted across the page, and an animation that a
 * test leaves running holds one until it finishes, which can be during a
 * later test. So each test's animations are stopped before the next.
 */
const unstopped: Array<{ stop: VoidFunction }> = []
const animateElement: typeof animate = (...args) => {
    const started = animate(...args)
    unstopped.push(...started)
    return started
}

afterEach(() => {
    unstopped.forEach((animation) => animation.stop())
    unstopped.length = 0
    jest.restoreAllMocks()
})

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

const wait = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * How far a WAAPI animation is from the animation that drives it, in
 * milliseconds. Both are read at one moment, as a busy machine can stall
 * between two reads, and at twice the speed that doubles.
 */
const drift = (waapi: MockAnimation, animation: { time: number }) => {
    const clock = jest
        .spyOn(performance, "now")
        .mockReturnValue(performance.now())
    const distance = Math.abs(waapi.currentTime! - animation.time * 1000)
    clock.mockRestore()
    return distance
}

/**
 * Wait frames until an element has a WAAPI transform animation, as a
 * group builds on a timer that a busy machine can run late.
 */
const untilRunning = async (element: Element, timeout: number) => {
    const end = performance.now() + timeout
    while (!running(element).length && performance.now() < end) {
        await nextFrame()
    }
    return running(element)
}

/**
 * WAAPI animations ever created on an element. Earlier tests' animations
 * are still running and can rebuild during a later test, so count per
 * element rather than reading the shared animations list.
 */
const created = (element: Element) =>
    animations.filter((animation) => animation.element === element)

/**
 * WAAPI transform animations on an element that haven't been cancelled.
 */
const running = (element: Element) =>
    created(element).filter(
        (animation) =>
            animation.keyframes && !animation.cancel.mock.calls.length
    ) as Array<MockAnimation & { keyframes: { transform: string[] } }>

/**
 * Evaluate a CSS linear() easing at progress t.
 */
const linearAt = (easing: string, t: number) => {
    const items = easing.slice(7, -1).split(",")
    const points = items.map((item, i) => {
        const [value, position] = item.trim().split(" ")
        return [
            parseFloat(value),
            position ? parseFloat(position) / 100 : i / (items.length - 1),
        ]
    })
    for (let i = 1; i < points.length; i++) {
        const [v0, p0] = points[i - 1]
        const [v1, p1] = points[i]
        if (t <= p1)
            return p1 === p0 ? v1 : v0 + ((v1 - v0) * (t - p0)) / (p1 - p0)
    }
    return points[points.length - 1][0]
}

const readX = (transform: string) =>
    parseFloat(transform.match(/translateX\(([\d.]+)px\)/)![1])

/**
 * The x a WAAPI animation shows a number of ms after it starts, for
 * animations with linear or linear() easing.
 */
const xAt = ({ keyframes, options }: MockAnimation, ms: number) => {
    const { transform, offset } = keyframes as any
    const { easing, iterations = 1, direction } = options as any
    let p = Math.min(iterations, Math.max(0, ms / (options.duration as number)))
    const iteration = p && p === Math.floor(p) ? p - 1 : Math.floor(p)
    p -= iteration
    if (direction === "alternate" && iteration % 2) p = 1 - p
    if (easing.startsWith("linear(")) p = linearAt(easing, p)
    const offsets: number[] =
        offset ||
        transform.map((_: string, i: number) => i / (transform.length - 1))
    for (let i = 1; i < offsets.length; i++) {
        if (p <= offsets[i]) {
            const span = offsets[i] - offsets[i - 1]
            const [a, b] = [readX(transform[i - 1]), readX(transform[i])]
            let q = span ? (p - offsets[i - 1]) / span : 1
            const segment = (keyframes as any).easing?.[i - 1]
            if (segment?.startsWith("linear(")) q = linearAt(segment, q)
            return a + (b - a) * q
        }
    }
    return readX(transform[transform.length - 1])
}

describe("independent transform acceleration", () => {
    /**
     * A touch device with no layers to spare, unless a test says
     * otherwise: only then do few repainting elements hold transforms on
     * the main thread.
     */
    const media = { matches: true }
    const { touch: touchLimit } = groups.layerLimits
    beforeAll(() => {
        window.matchMedia = (() => media) as any
        groups.layerLimits.touch = 0
    })
    afterAll(() => {
        groups.layerLimits.touch = touchLimit
    })
    afterEach(() => {
        media.matches = true
        groups.layerLimits.touch = 0
    })

    it("composes every transform on an element into one WAAPI animation", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100], scale: [1, 2] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        const [{ keyframes, options, startTime }] = running(element)
        const { transform } = keyframes

        /**
         * Sampled from now, which is a little after the animation started,
         * until it ends.
         */
        expect(readX(transform[0])).toBeLessThan(10)
        expect(transform[transform.length - 1]).toBe(
            "translateX(100px) scale(2) "
        )
        for (let i = 1; i < transform.length; i++) {
            expect(readX(transform[i])).toBeGreaterThan(readX(transform[i - 1]))
        }
        expect(options.easing).toBe("linear")
        expect(options.duration).toBeGreaterThan(900)
        /**
         * A slow first frame starts the animation from then, so it lasts
         * the full 1000ms, give or take floating point error.
         */
        expect(options.duration).toBeLessThan(1000.001)
        expect(startTime).not.toBe(null)
    })

    it("only groups a value when animated as a named property", async () => {
        const element = document.createElement("div")
        const x = getElementNode(element).getValue("x", 0)
        const transition = { duration: 1, ease: "linear" } as const

        const scalar = animateSingleValue(x, 100, transition)
        unstopped.push(scalar)
        await nextFrame()
        expect(running(element)).toHaveLength(0)

        x.run(animateMotionValue("x", x, 200, transition))
        unstopped.push(x)
        await nextFrame()
        expect(running(element)).toHaveLength(1)
        const { transform } = running(element)[0].keyframes
        expect(transform[transform.length - 1]).toBe("translateX(200px) ")
    })

    it("composes opacity into the WAAPI animation of the transforms it moves with", async () => {
        const element = document.createElement("div")

        const animation = animateElement(
            element,
            { x: [0, 100], opacity: [0, 1] },
            { duration: 0.1, ease: "linear" }
        )
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        const { keyframes } = running(element)[0] as any
        expect(keyframes.transform.at(-1)).toBe("translateX(100px) ")
        expect(keyframes.opacity.at(-1)).toBe(1)
        expect(keyframes.opacity).toHaveLength(keyframes.transform.length)

        await Promise.all(animation)
        expect(element.style.opacity).toBe("1")
        expect(element.style.transform).toBe("translateX(100px)")
    })

    it("holds opacity with an inline style while only the transforms move", async () => {
        const element = document.createElement("div")

        const animation = animateElement(
            element,
            { x: [0, 100], opacity: [0, 0.5] },
            { duration: 0.3, ease: "linear", opacity: { duration: 0.1 } }
        )
        await wait(150)
        await nextFrame()

        /**
         * The WAAPI animation holds opacity where it ended, as does its
         * inline style.
         */
        const { keyframes } = running(element).at(-1) as any
        expect(keyframes.opacity?.at(-1) ?? 0.5).toBe(0.5)
        expect(element.style.opacity).toBe("0.5")

        await Promise.all(animation)
        expect(element.style.opacity).toBe("0.5")
        expect(element.style.transform).toBe("translateX(100px)")
    })

    it("gives opacity animated without a transform a WAAPI animation of its own", async () => {
        const element = document.createElement("div")

        animateElement(element, { opacity: [0, 1] }, { duration: 0.1 })
        await nextFrame()

        const [{ keyframes }] = running(element) as any
        expect(keyframes.opacity).toEqual([0, 1])
        expect(keyframes.transform).toBe(undefined)
    })

    describe("values of an element that share timing", () => {
        const start = (element: HTMLElement, duration = 1) =>
            animateElement(
                element,
                {
                    transform: ["translateX(0px)", "translateX(100px)"],
                    opacity: [1, 0.5],
                },
                { duration, ease: "linear" }
            )

        it("play in one WAAPI animation", async () => {
            const element = document.createElement("div")
            start(element)
            await nextFrame()

            expect(created(element)).toHaveLength(1)
            const { keyframes } = created(element)[0] as any
            expect(keyframes.transform).toEqual([
                "translateX(0px)",
                "translateX(100px)",
            ])
            expect(keyframes.opacity).toEqual([1, 0.5])
        })

        it("play in one WAAPI animation once read from the element", async () => {
            const element = document.createElement("div")
            animateElement(
                element,
                { transform: "translateX(100px)", opacity: 0.5 },
                { duration: 1, ease: "linear" }
            )
            await nextFrame()

            expect(created(element)).toHaveLength(1)
            const { keyframes } = created(element)[0] as any
            expect(keyframes.transform[1]).toBe("translateX(100px)")
            expect(keyframes.opacity[1]).toBe(0.5)
        })

        /**
         * Browsers without KeyframeEffect.setKeyframes (Chrome before 84)
         * can't join a value to a WAAPI animation that has started. Each
         * value still plays on WAAPI, in an animation of its own.
         */
        it("play apart on WAAPI where keyframes can't be set", async () => {
            const animate = Element.prototype.animate
            Element.prototype.animate = function (...args: any[]) {
                const animation: any = (animate as any).apply(this, args)
                delete animation.effect.setKeyframes
                return animation
            }
            try {
                const element = document.createElement("div")
                start(element)
                await nextFrame()

                const names = created(element).map((animation) =>
                    Object.keys(animation.keyframes!).sort().join()
                )
                expect(names.sort()).toEqual(["opacity", "transform"])
                expect(element.style.transform).toBe("")
            } finally {
                Element.prototype.animate = animate
            }
        })

        it("play apart when their timing differs", async () => {
            const element = document.createElement("div")
            animateElement(
                element,
                {
                    transform: ["translateX(0px)", "translateX(100px)"],
                    opacity: [1, 0.5],
                },
                { duration: 1, ease: "linear", opacity: { duration: 0.5 } }
            )
            await nextFrame()

            expect(created(element)).toHaveLength(2)
        })

        it("start a value the compositor can't run at once, alone", async () => {
            const element = document.createElement("div")
            animateElement(
                element,
                {
                    transform: ["translateX(0px)", "translateX(100px)"],
                    filter: ["blur(0px)", "blur(10px)"],
                    opacity: [1, 0.5],
                },
                { duration: 1, ease: "linear" }
            )
            await nextFrame()

            const names = created(element).map((animation) =>
                Object.keys(animation.keyframes!).sort().join()
            )
            expect(names.sort()).toEqual(["filter", "opacity,transform"])
        })

        it("keep playing when one is interrupted", async () => {
            const element = document.createElement("div")
            start(element, 0.2)
            await nextFrame()
            const [shared] = created(element)

            animateElement(element, { opacity: 0 }, { duration: 0.1 })
            await nextFrame()

            expect(shared.cancel).not.toHaveBeenCalled()
            expect((shared.keyframes as any).opacity).toBe(undefined)
            expect(shared.keyframes!.transform).toEqual([
                "translateX(0px)",
                "translateX(100px)",
            ])
            const [, interrupting] = created(element) as any
            expect(interrupting.keyframes.opacity[0]).toBeLessThan(1)
            expect(interrupting.keyframes.opacity[0]).toBeGreaterThan(0.5)

            await wait(250)
            await nextFrame()
            expect(shared.cancel).toHaveBeenCalled()
            expect(element.style.transform).toBe("translateX(100px)")
            expect(element.style.opacity).toBe("0")
        })

        it("keep playing when one is stopped", async () => {
            const element = document.createElement("div")
            const [, opacity] = start(element)
            await nextFrame()
            const [shared] = created(element)

            await wait(50)
            opacity.stop()

            expect(shared.cancel).not.toHaveBeenCalled()
            expect((shared.keyframes as any).opacity).toBe(undefined)
            expect(parseFloat(element.style.opacity)).toBeLessThan(1)
            expect(parseFloat(element.style.opacity)).toBeGreaterThan(0.5)
        })

        it("finish together", async () => {
            const element = document.createElement("div")
            const animations = start(element, 0.1)
            await nextFrame()

            await Promise.all(animations)
            expect(created(element)[0].cancel).toHaveBeenCalled()
            expect(element.style.transform).toBe("translateX(100px)")
            expect(element.style.opacity).toBe("0.5")
        })

        it("can be paused and seeked together", async () => {
            const element = document.createElement("div")
            const [transform, opacity] = start(element)
            await nextFrame()
            const [shared] = created(element)

            transform.pause()
            transform.time = 0.5
            expect(shared.currentTime).toBe(500)
            expect(opacity.time).toBe(0.5)
            expect(created(element)).toHaveLength(1)
        })
    })

    it("includes transforms that aren't animating", async () => {
        const element = document.createElement("div")
        const rotate = motionValue(45)
        styleEffect(element, { rotate })

        animateElement(element, { x: [0, 100] }, { duration: 0.1 })
        await nextFrame()

        const { transform } = running(element)[0].keyframes
        expect(transform[0]).toMatch(
            /^translateX\([\d.]+px\) rotate\(45deg\) $/
        )
        expect(transform[transform.length - 1]).toBe(
            "translateX(100px) rotate(45deg) "
        )
    })

    it("doesn't write styles on the main thread while animating", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()
        await nextFrame()
        const style = element.style.transform
        await wait(50)
        await nextFrame()

        expect(element.style.transform).toBe(style)
    })

    it("rebuilds when another value starts, keeping one animation", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        await wait(100)

        animateElement(
            element,
            { scale: [1, 2] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()

        expect(created(element).length).toBeGreaterThan(1)
        expect(running(element)).toHaveLength(1)
        const [waapi] = running(element)
        // x carries on from where it was.
        const x = xAt(waapi, waapi.currentTime!)
        expect(x).toBeGreaterThan(5)
        expect(x).toBeLessThan(40)
        /**
         * Both are linear, so they're composed exactly: a keyframe where
         * scale starts, with x where it is then and scale at 1.
         */
        const { transform } = waapi.keyframes
        const start = transform.filter((t) => /scale\(1\)/.test(t)).pop()!
        expect(readX(start)).toBeGreaterThan(5)
        expect(readX(start)).toBeLessThan(40)
        expect(transform[transform.length - 1]).toBe(
            "translateX(100px) scale(2) "
        )
    })

    it("writes the final transform and cancels the animation on finish", async () => {
        const element = document.createElement("div")

        await Promise.all(
            animateElement(element, { x: [0, 100] }, { duration: 0.05 })
        )
        await nextFrame()

        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toBe("translateX(100px)")
    })

    /**
     * WebKit never collects a WAAPI animation once it has run, nor what its
     * event handlers reference, here the group and its element (#4034).
     */
    it("removes the handlers of the WAAPI animations it cancels", async () => {
        const element = document.createElement("div")

        /**
         * x outlasts scale by far, so however slowly the timers run,
         * scale finishes while x is running. Its repeat can't share x's
         * timeline, so the group makes a new WAAPI animation for x alone.
         */
        const [x] = animateElement(element, { x: [0, 100] }, { duration: 10 })
        await Promise.all(
            animateElement(
                element,
                { scale: [1, 2] },
                { duration: 0.025, repeat: 1 }
            )
        )
        await nextFrame()
        x.stop()
        await nextFrame()

        expect(running(element)).toHaveLength(0)
        expect(created(element).length).toBeGreaterThan(1)
        for (const animation of created(element) as any[]) {
            expect(animation.onfinish).toBeNull()
            expect(animation.oncancel).toBeNull()
        }
    })

    it("hands velocity to an interrupting animation", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        await wait(100)

        const x = styleEffect.get(element, "x")!
        animateElement(element, { x: 0 }, { duration: 1 })

        // ~100px per second, sampled from the WAAPI animation's timing.
        expect(x.getVelocity()).toBeGreaterThan(80)
        expect(x.getVelocity()).toBeLessThan(120)
    })

    it("hands its velocity per second, at any speed, from a value on a WAAPI animation of its own", async () => {
        for (const speed of [2, -1]) {
            const element = document.createElement("div")
            const [animation] = animateElement(
                element,
                { opacity: [0, 1] },
                { duration: 1, ease: "linear" }
            )
            animation.speed = speed
            speed < 0 && (animation.time = 0.8)
            await nextFrame()
            await wait(100)

            const opacity = styleEffect.get(element, "opacity")!
            animateElement(element, { opacity: 0.5 }, { duration: 1 })

            // 1 per second, at the animation's speed.
            expect(Math.abs(opacity.getVelocity() - speed)).toBeLessThan(0.2)
        }
    })

    it("moves to the main thread when a value can't be accelerated", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()
        expect(running(element)).toHaveLength(1)

        animateElement(
            element,
            { y: [0, 100] },
            { type: "inertia", velocity: 500 }
        )
        await nextFrame()
        expect(running(element)).toHaveLength(0)

        // Both values now render on the main thread.
        const style = element.style.transform
        await wait(50)
        await nextFrame()
        expect(element.style.transform).not.toBe(style)
        expect(element.style.transform).toContain("translateX")
        expect(element.style.transform).toContain("translateY")
    })

    it("leaves an inertia animation with no velocity where it started", async () => {
        const element = document.createElement("div")
        const onComplete = jest.fn()

        /**
         * As a drag is released without momentum. Inertia has no target:
         * it ends where its velocity takes it.
         */
        animateElement(
            element,
            { x: [120, 0] },
            { type: "inertia", velocity: 0, onComplete }
        )
        await nextFrame()
        await nextFrame()
        await nextFrame()

        expect(onComplete).toBeCalledTimes(1)
        expect(element.style.transform).toBe("translateX(120px)")
    })

    it("finishes a value that can't be accelerated if it ends before the group builds", async () => {
        const element = document.createElement("div")
        const onComplete = jest.fn()

        const [animation] = animateElement(
            element,
            { scale: [1, 0.5] },
            { duration: 0.1, onUpdate: () => {}, onComplete }
        )

        /**
         * The main thread is busy past the end, before the group builds,
         * as when the same click starts a long render.
         */
        const start = performance.now()
        while (performance.now() - start < 150) {}

        const finished = await Promise.race([
            animation.finished.then(() => true),
            wait(300).then(() => false),
        ])

        expect(finished).toBe(true)
        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(element.style.transform).toBe("scale(0.5)")
    })

    it("finishes a value that can't be accelerated when completed before the group builds", async () => {
        const element = document.createElement("div")
        const onComplete = jest.fn()

        const [animation] = animateElement(
            element,
            { scale: [1, 0.5] },
            { duration: 1, onUpdate: () => {}, onComplete }
        )
        animation.complete()
        await nextFrame()

        expect(onComplete).toHaveBeenCalledTimes(1)
        expect(element.style.transform).toBe("scale(0.5)")
    })

    it("stays on the main thread for values a mixer mixes", async () => {
        const element = document.createElement("div")
        let mixed = 0
        const mixer = (a: string, b: string) => (p: number) => {
            mixed++
            return p < 0.5 ? a : b
        }

        animateElement(
            element,
            { x: ["0px", "100px"] },
            { duration: 1, ease: "linear", mixer }
        )
        await nextFrame()
        await nextFrame()

        expect(running(element)).toHaveLength(0)
        expect(mixed).toBeGreaterThan(0)
    })

    it("accelerates values a mixer declines", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: ["0px", "100px"] },
            { duration: 1, ease: "linear", mixer: () => undefined }
        )
        await nextFrame()
        await nextFrame()

        expect(running(element)).toHaveLength(1)
    })

    it("accelerates numbers with a mixer, as it leaves them to the usual blending", async () => {
        const element = document.createElement("div")
        const mixer = jest.fn()

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear", mixer }
        )
        await nextFrame()
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        expect(mixer).not.toHaveBeenCalled()
    })

    it("moves to the main thread when another source keeps writing a transform", async () => {
        /**
         * Frames are 1000/60ms apart however long this environment takes
         * between them, so writes in consecutive frames always land within
         * the churn window. Not useManualTiming, which turns WAAPI off.
         */
        let now = performance.now()
        jest.spyOn(performance, "now").mockImplementation(() => now)
        const nextFrameAt60fps = () => {
            now += 1000 / 60
            return nextFrame()
        }

        const element = document.createElement("div")
        const rotate = motionValue(0)
        styleEffect(element, { rotate })

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrameAt60fps()
        expect(running(element)).toHaveLength(1)

        // One outside write rebuilds the animation with the new value.
        rotate.set(10)
        await nextFrameAt60fps()
        expect(running(element)).toHaveLength(1)
        expect(running(element)[0].keyframes.transform[0]).toContain(
            "rotate(10deg)"
        )

        // Writing every frame moves it to the main thread.
        rotate.set(20)
        await nextFrameAt60fps()
        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toContain("rotate(20deg)")
    })

    it("uses two keyframes and the shared easing when values share a transition", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100], scale: [1, 2] },
            { duration: 1, ease: "easeOut" }
        )
        await nextFrame()

        const [{ keyframes, options }] = running(element)
        expect(keyframes.transform).toHaveLength(2)
        expect(keyframes.transform[1]).toBe("translateX(100px) scale(2) ")
        expect(options.easing).toBe("ease-out")
    })

    it("uses two keyframes for springs that share a transition", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100], rotate: [0, 90] },
            { type: "spring", stiffness: 300, damping: 20 }
        )
        await nextFrame()

        const [{ keyframes, options }] = running(element)
        expect(keyframes.transform).toHaveLength(2)
        expect(options.easing).toMatch(/^linear\(/)
    })

    it("samples few keyframes when values have different transitions", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "easeOut" }
        )
        animateElement(
            element,
            { scale: [1, 2] },
            { duration: 0.5, ease: "easeIn" }
        )
        await nextFrame()

        const [{ keyframes, options }] = running(element)
        const { transform, offset } = keyframes as any
        expect(options.easing).toBe("linear")
        expect(offset).toHaveLength(transform.length)
        expect(transform.length).toBeGreaterThan(2)
        // Sampled once, until x ends, with a keyframe where scale ends.
        expect(transform.length).toBeLessThan(60)
        expect(offset.some((o: number) => Math.abs(o - 0.5) < 1e-9)).toBe(true)
        expect(options.duration).toBeGreaterThan(950)
        expect(options.duration).toBeLessThan(1000.001)
    })

    it("samples only while values with different easings overlap, and builds once", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { y: [0, 200] },
            { duration: 10, ease: "linear" }
        )
        await nextFrame()
        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()

        const [waapi] = running(element)
        const { transform } = waapi.keyframes as any
        const { duration } = waapi.options as { duration: number }
        // Sampled while x moves, then y alone, linear, to its end.
        expect(transform.length).toBeLessThan(70)
        expect(duration).toBeGreaterThan(9900)
        expect(transform[transform.length - 2]).toMatch(/^translateX\(100px\)/)
        expect(transform[transform.length - 1]).toBe(
            "translateX(100px) translateY(200px) "
        )

        await wait(1100)
        await nextFrame()

        // y carries on in the same WAAPI animation.
        expect(running(element)).toEqual([waapi])
    })

    it("cancels the WAAPI animation it replaces when another value interrupts", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { y: [0, 200] },
            { duration: 10, ease: "linear" }
        )
        await nextFrame()
        const [first] = created(element)

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()

        expect(first.cancel).toHaveBeenCalled()
        const live = created(element).filter(
            (animation) => !animation.cancel.mock.calls.length
        )
        /**
         * One animation of the transform.
         */
        expect(live).toHaveLength(1)
    })

    it("samples each value few times to rebuild after an interrupt", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { y: [0, 200] },
            { duration: 10, ease: "linear" }
        )
        await nextFrame()
        animateElement(element, { x: [0, 100] }, { duration: 1 })
        const sampleAt = jest.spyOn(ValueTrack.prototype, "sampleAt")
        await nextFrame()

        /**
         * x and y have different easings, which a few samples show,
         * without sampling both every 10ms to compare them.
         */
        expect(sampleAt.mock.calls.length).toBeLessThan(400)
    })

    it("composes linear values with different durations into one WAAPI animation", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: 100 }, { duration: 0.5, ease: "linear" })
        animateElement(element, { y: 50 }, { duration: 0.3, ease: "linear" })
        animateElement(
            element,
            { rotate: 45 },
            { duration: 0.7, ease: "linear" }
        )
        await nextFrame()

        expect(created(element)).toHaveLength(1)
        const [{ keyframes, options }] = running(element)
        const { transform, offset } = keyframes as any

        /**
         * A keyframe where each value ends, and the values that are
         * still moving split exactly there, as their easing is linear.
         */
        expect(transform).toHaveLength(4)
        expect(offset.map((o: number) => o.toFixed(3))).toEqual([
            "0.000",
            (3 / 7).toFixed(3),
            (5 / 7).toFixed(3),
            "1.000",
        ])
        expect(readX(transform[1])).toBeCloseTo(60, 0)
        expect(transform[1]).toMatch(/translateY\(50px\)/)
        expect(transform[3]).toBe(
            "translateX(100px) translateY(50px) rotate(45deg) "
        )
        expect(options.easing).toBe("linear")
        expect(options.duration).toBeGreaterThan(650)
        expect(options.duration).toBeLessThan(700.001)
    })

    it("finishes each value with different durations at its own end without rebuilding", async () => {
        const element = document.createElement("div")
        const start = performance.now()
        const finished: number[] = []

        const [x] = animateElement(
            element,
            { x: 100 },
            { duration: 0.5, ease: "linear" }
        )
        const [y] = animateElement(
            element,
            { y: 50 },
            { duration: 0.3, ease: "linear" }
        )
        const [rotate] = animateElement(
            element,
            { rotate: 45 },
            { duration: 0.7, ease: "linear" }
        )
        const record = (i: number) => () =>
            (finished[i] = performance.now() - start)
        const done = Promise.all([
            x.then(record(0)),
            y.then(record(1)),
            rotate.then(record(2)),
        ])

        await y
        expect(finished[1]).toBeGreaterThan(280)
        expect(finished[1]).toBeLessThan(450)
        expect(element.style.transform).toBe("")

        await x
        expect(finished[0]).toBeGreaterThan(480)
        expect(finished[0]).toBeLessThan(650)

        /**
         * The one WAAPI animation runs on for rotate.
         */
        expect(created(element)).toHaveLength(1)
        expect(running(element)).toHaveLength(1)

        await done
        expect(finished[2]).toBeGreaterThan(680)
        expect(element.style.transform).toBe(
            "translateX(100px) translateY(50px) rotate(45deg)"
        )
    })

    it("builds values with different durations and easings once", async () => {
        const element = document.createElement("div")

        const [x] = animateElement(
            element,
            { x: 100 },
            { duration: 0.5, ease: "easeInOut" }
        )
        const [y] = animateElement(
            element,
            { y: 50 },
            { duration: 0.3, ease: "easeOut" }
        )
        const [rotate] = animateElement(
            element,
            { rotate: 45 },
            { duration: 0.7, ease: "easeIn" }
        )
        await nextFrame()

        const [waapi] = running(element)
        const { transform, offset } = waapi.keyframes as any
        expect(waapi.options.duration).toBeGreaterThan(650)
        expect(transform.length).toBeLessThan(60)
        /**
         * A keyframe where each value ends, at its end.
         */
        const row = (at: number) =>
            transform[offset.findIndex((o: number) => Math.abs(o - at) < 1e-9)]
        expect(row(3 / 7)).toMatch(/translateY\(50px\)/)
        expect(row(5 / 7)).toMatch(/^translateX\(100px\) translateY\(50px\)/)

        await y
        await x
        expect(created(element)).toEqual([waapi])
        await rotate
        expect(element.style.transform).toBe(
            "translateX(100px) translateY(50px) rotate(45deg)"
        )
    })

    it("rebuilds rather than retimes once a value with a different duration has ended", async () => {
        const element = document.createElement("div")

        const [x] = animateElement(
            element,
            { x: 100 },
            { duration: 0.3, ease: "linear" }
        )
        const [rotate] = animateElement(
            element,
            { rotate: 45 },
            { duration: 2, ease: "linear" }
        )
        await x
        rotate.time = 0.1
        await nextFrame()

        /**
         * x has finished, so seeking rotate back doesn't move it.
         */
        const [waapi] = running(element)
        expect(xAt(waapi, waapi.currentTime!)).toBeCloseTo(100, 0)
    })

    it("doesn't compose values with different timing across a gap where nothing moves", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: 100 }, { duration: 0.3, ease: "linear" })
        animateElement(
            element,
            { y: 50 },
            { duration: 0.3, delay: 1, ease: "linear" }
        )
        await nextFrame()

        /**
         * Only until x ends, so no layer is held while nothing moves.
         */
        const [{ options }] = running(element)
        expect(options.duration).toBeLessThanOrEqual(300)
    })

    it("samples spans of values with different durations whose easing can't be split", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: 100 }, { duration: 0.5, ease: "easeOut" })
        animateElement(element, { y: 50 }, { duration: 0.3, ease: "linear" })
        await nextFrame()

        const [{ keyframes, options }] = running(element)
        expect(keyframes.transform.length).toBeGreaterThan(4)
        expect(options.duration).toBeGreaterThan(450)
        expect(options.duration).toBeLessThan(500.001)
    })

    it("pauses, seeks and plays the WAAPI animation without rebuilding it", async () => {
        const element = document.createElement("div")

        const animation = animateElement(
            element,
            { x: [0, 100], y: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        const [waapi] = running(element)
        const count = created(element).length

        animation.forEach((a) => a.pause())
        await nextFrame()
        expect(waapi.playState).toBe("paused")

        animation.forEach((a) => (a.time = 0.5))
        await nextFrame()
        // The values share a tween, so the WAAPI animation is that tween,
        // from when it started.
        expect(waapi.currentTime).toBeCloseTo(500, 1)

        animation.forEach((a) => a.play())
        await nextFrame()
        expect(waapi.playbackRate).toBe(1)

        await wait(100)
        animation.forEach((a) => (a.speed = 2))
        await nextFrame()
        expect(waapi.playbackRate).toBe(2)
        expect(drift(waapi, animation[0])).toBeLessThan(20)

        expect(created(element).length).toBe(count)
        expect(running(element)).toEqual([waapi])
    })

    it("writes a held value once however often it's paused and seeked", async () => {
        const element = document.createElement("div")

        const animation = animateElement(
            element,
            { x: [0, 100], y: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        const sync = jest.spyOn(ValueTrack.prototype, "sync")

        for (let i = 0; i <= 10; i++) {
            animation.forEach((a) => {
                a.pause()
                a.time = i / 20
                a.speed = i % 2 ? 1 : 2
                a.play()
                a.pause()
            })
        }
        await nextFrame()

        // Once per value, when the group builds.
        expect(sync).toHaveBeenCalledTimes(2)
        const { motionValue } = (animation[0] as any).options
        expect(motionValue.getCurrent()).toBeCloseTo(50, 0)
        expect(motionValue.get()).toBeCloseTo(50, 0)
    })

    it("builds the groups of many elements in one microtask", async () => {
        const elements = Array.from({ length: 10 }, () =>
            document.createElement("div")
        )
        const queue = jest.spyOn(globalThis, "queueMicrotask")

        elements.forEach((element) =>
            animateElement(element, { x: [0, 100] }, { duration: 1 })
        )
        expect(queue.mock.calls.length).toBeLessThan(5)
        await nextFrame()

        elements.forEach((element) => expect(running(element)).toHaveLength(1))
    })

    /**
     * Animate elements in one call, as animate() does for a list of them.
     */
    const animateCall = (
        elements: HTMLElement[],
        keyframes: any,
        transition: any = {}
    ) => {
        const ref: MultiValueRef = {}
        elements.forEach((element, i) =>
            animateElement(
                element,
                keyframes,
                { ...transition, delay: transition.delay?.(i) },
                undefined,
                ref
            )
        )
        ref.animation!.start()
    }

    it("composes the keyframes of a call's elements once when they match", async () => {
        /**
         * Composing writes each keyframe's transform functions. Other
         * tests' animations can rebuild meanwhile, so only this target's
         * are counted.
         */
        const count = async (n: number) => {
            const elements = Array.from({ length: n }, () =>
                document.createElement("div")
            )
            const spy = jest.spyOn(buildTransform, "transformFunction")
            animateCall(
                elements,
                { x: [0, 123], rotate: [0, 45] },
                { duration: 1, ease: "linear" }
            )
            await nextFrame()
            const calls = spy.mock.calls.filter(([, v]) => v === 123).length
            spy.mockRestore()
            elements.forEach((element) =>
                expect(running(element)[0].keyframes.transform).toEqual([
                    "translateX(0px) rotate(0deg) ",
                    "translateX(123px) rotate(45deg) ",
                ])
            )
            return calls
        }

        expect(await count(1)).toBe(1)
        expect(await count(5)).toBe(1)
    })

    it("doesn't share keyframes between elements that compose different ones", async () => {
        const [a, b, c] = Array.from({ length: 3 }, () =>
            document.createElement("div")
        )
        styleEffect(b, { rotate: motionValue(45) })
        animateElement(c, { x: 50 }, { duration: 0 })
        await nextFrame()

        animateCall([a, b, c], { x: 100 }, { duration: 1, ease: "linear" })
        await nextFrame()

        expect(running(a)[0].keyframes.transform).toEqual([
            "translateX(0px) ",
            "translateX(100px) ",
        ])
        expect(running(b)[0].keyframes.transform).toEqual([
            "translateX(0px) rotate(45deg) ",
            "translateX(100px) rotate(45deg) ",
        ])
        expect(running(c)[0].keyframes.transform).toEqual([
            "translateX(50px) ",
            "translateX(100px) ",
        ])
    })

    it("doesn't share keyframes between staggered elements", async () => {
        const elements = Array.from({ length: 3 }, () =>
            document.createElement("div")
        )
        animateCall(
            elements,
            { x: [0, 100] },
            { duration: 1, ease: "linear", delay: (i: number) => i * 0.05 }
        )
        await nextFrame()

        const starts = elements.map((element) => running(element)[0].startTime!)
        expect(starts[1] - starts[0]).toBeCloseTo(50, 0)
        expect(starts[2] - starts[1]).toBeCloseTo(50, 0)
    })

    it("makes a tween's generator only once it's sampled on the main thread", async () => {
        const element = document.createElement("div")

        const [animation] = animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        expect(running(element)).toHaveLength(1)
        expect((animation as unknown as ValueTrack).generator).toBeUndefined()

        /**
         * Another value that can't be accelerated moves both to the main
         * thread, which samples x from its generator.
         */
        animateElement(
            element,
            { y: [0, 100] },
            { type: "inertia", velocity: 500 }
        )
        await nextFrame()
        expect(running(element)).toHaveLength(0)
        await wait(50)
        await nextFrame()
        expect((animation as unknown as ValueTrack).generator).toBeDefined()
        const x = readX(element.style.transform)
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThan(100)
    })

    it("seeks a paused animation every frame without moving to the main thread", async () => {
        const element = document.createElement("div")

        const animation = animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        animation.forEach((a) => a.pause())
        await nextFrame()

        for (let i = 1; i <= 5; i++) {
            animation.forEach((a) => (a.time = i * 0.1))
            await nextFrame()
        }
        await nextFrame()

        // Nothing moves, so there's nothing to build.
        expect(created(element)).toHaveLength(0)
        expect(element.style.transform).toBe("translateX(50px)")
        expect((animation[0] as any).isAccelerated()).toBe(true)

        animation.forEach((a) => a.play())
        await nextFrame()
        const [waapi] = running(element)
        expect(xAt(waapi, 0)).toBeCloseTo(0, 0)
        expect(xAt(waapi, 1000)).toBeCloseTo(100, 0)
    })

    it("changes the speed of a running animation without restarting it", async () => {
        const element = document.createElement("div")
        const animation = animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        const [waapi] = running(element)
        const setStartTime = jest.spyOn(waapi, "startTime", "set")
        await wait(100)

        /**
         * Setting playbackRate and startTime restarts a running compositor
         * animation, which can show the underlying value for a frame.
         */
        animation.forEach((a) => (a.speed = -1))
        await nextFrame()

        expect(waapi.updatePlaybackRate).toHaveBeenCalledWith(-1)
        expect(waapi.playbackRate).toBe(-1)
        expect(setStartTime).not.toHaveBeenCalled()
        expect(running(element)).toEqual([waapi])
    })

    it("keeps its place when the speed of a running animation changes", async () => {
        const element = document.createElement("div")
        const animation = animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        const [waapi] = running(element)

        await wait(200)
        animation.forEach((a) => (a.speed = 2))
        await nextFrame()

        expect(waapi.updatePlaybackRate).toHaveBeenCalledWith(2)
        expect(drift(waapi, animation[0])).toBeLessThan(20)
        expect(running(element)).toEqual([waapi])
    })

    it("finishes an animation that ends sooner on its own finish event", async () => {
        const element = document.createElement("div")
        let finishedAt = 0
        const start = performance.now()

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        const [short] = animateElement(
            element,
            { scale: [1, 2] },
            { duration: 0.1 }
        )
        await short.then(() => (finishedAt = performance.now() - start))

        /**
         * Well before x's 1s, though how long after 100ms depends on how
         * busy the test machine is.
         */
        expect(finishedAt).toBeGreaterThan(80)
        expect(finishedAt).toBeLessThan(800)
        // x is still running on the compositor.
        expect(running(element)).toHaveLength(1)
    })

    it("writes none when the transform ends at its defaults", async () => {
        const element = document.createElement("div")

        await Promise.all(
            animateElement(element, { x: [100, 0] }, { duration: 0.05 })
        )
        await nextFrame()

        expect(element.style.transform).toBe("none")
    })

    it("doesn't hold a transform for values that don't move", async () => {
        const element = document.createElement("div")

        const finished = animateElement(
            element,
            { x: [0, 0], y: [0, 0] },
            { duration: 0.05 }
        )
        await nextFrame()

        // A transform, even at its default, makes a containing block.
        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toBe("none")
        await Promise.all(finished)
    })

    it.each([
        ["duration: 0", { y: 50 }, { duration: 0 }],
        ["keyframes that don't change", { y: [50, 50] }, { duration: 1 }],
    ])(
        "adds a value set instantly (%s) while the group is accelerated",
        async (_, values, transition) => {
            const element = document.createElement("div")

            animateElement(
                element,
                { x: [0, 100] },
                { duration: 1, ease: "linear" }
            )
            await nextFrame()
            expect(running(element)).toHaveLength(1)

            animateElement(element, values as any, transition)
            await nextFrame()
            await nextFrame()

            const [{ keyframes }] = running(element)
            for (const transform of keyframes.transform) {
                expect(transform).toContain("translateY(50px)")
            }
        }
    )

    it("ignores pause() and play() on an animation that was interrupted", async () => {
        const element = document.createElement("div")

        const first = animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        animateElement(element, { x: 50 }, { duration: 0.2, ease: "linear" })
        await nextFrame()

        first.forEach((a) => a.pause())
        first.forEach((a) => a.play())
        await nextFrame()

        const [{ keyframes }] = running(element)
        expect(keyframes.transform[keyframes.transform.length - 1]).toBe(
            "translateX(50px) "
        )

        // The interrupted animation doesn't hold the group open.
        await wait(400)
        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toBe("translateX(50px)")
    })

    it("repeats a shared easing as iterations", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100], y: [0, 30] },
            { duration: 1, ease: "easeInOut", repeat: 2 }
        )
        await nextFrame()

        const [{ keyframes, options }] = running(element)
        expect(keyframes.transform).toHaveLength(2)
        expect(options.easing).toBe("ease-in-out")
        expect(options.duration).toBeCloseTo(1000, 0)
        expect(options.iterations).toBe(3)
        expect(options.direction).toBe("normal")
    })

    it("reverses repeats as alternate iterations", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100], y: [0, 30] },
            {
                duration: 1,
                ease: "easeOut",
                repeat: Infinity,
                repeatType: "reverse",
            }
        )
        await nextFrame()

        const [waapi] = running(element)
        expect(waapi.options.iterations).toBe(Infinity)
        expect(waapi.options.direction).toBe("alternate")
        expect(xAt(waapi, 1500)).toBeCloseTo(xAt(waapi, 500), 0)
    })

    it("holds the last keyframe for a repeat delay", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear", repeat: 1, repeatDelay: 1 }
        )
        await nextFrame()

        const [waapi] = running(element)
        const { transform, offset } = waapi.keyframes as any
        expect(transform).toEqual([
            "translateX(0px) ",
            "translateX(100px) ",
            "translateX(100px) ",
        ])
        expect(offset).toEqual([0, 0.5, 1])
        expect(waapi.options.duration).toBeCloseTo(2000, 0)

        /**
         * It ends with its last iteration, not after another delay.
         */
        expect(waapi.options.iterations).toBe(1.5)
    })

    it("holds at both ends of a reversed repeat with a delay", async () => {
        const element = document.createElement("div")

        const [x] = animateElement(
            element,
            { x: [0, 100] },
            {
                duration: 1,
                ease: "linear",
                repeat: 1,
                repeatType: "reverse",
                repeatDelay: 1,
            }
        )
        await nextFrame()

        /**
         * WAAPI reverses a whole iteration, hold included. With half the
         * hold at each end of it, started half a hold in, the value moves
         * out, holds for the delay, moves back, and ends.
         */
        const [waapi] = running(element)
        const { transform, offset } = waapi.keyframes as any
        expect(transform).toEqual([
            "translateX(0px) ",
            "translateX(0px) ",
            "translateX(100px) ",
            "translateX(100px) ",
        ])
        expect(offset).toEqual([0, 0.25, 0.75, 1])
        expect(waapi.options.direction).toBe("alternate")
        expect(waapi.options.duration).toBeCloseTo(2000, 0)
        expect(waapi.options.iterations).toBe(1.75)
        expect(x.startTime! - waapi.startTime!).toBeCloseTo(500, 0)
    })

    it("doesn't delay an animation that doesn't repeat", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear", repeatDelay: 1 }
        )
        await nextFrame()

        const [waapi] = running(element)
        expect((waapi.keyframes as any).transform).toHaveLength(2)
        expect(waapi.options.duration).toBeCloseTo(1000, 0)
        expect(waapi.options.iterations).toBe(1)
    })

    it("jumps back to the start when sampled keyframes repeat", async () => {
        const element = document.createElement("div")

        animateElement(
            element,
            { x: [0, 100] },
            { duration: 1, ease: "linear", repeat: 2 }
        )
        animateElement(
            element,
            { scale: [1, 2] },
            { duration: 3, ease: "easeIn" }
        )
        await nextFrame()

        const [{ keyframes }] = running(element)
        const { transform, offset } = keyframes as any
        expect(offset).toHaveLength(transform.length)

        // Wherever x jumps back, it does so between two keyframes that are
        // less than a millisecond apart.
        const duration = 3000
        let jumps = 0
        for (let i = 1; i < transform.length; i++) {
            if (readX(transform[i - 1]) - readX(transform[i]) > 50) {
                jumps++
                expect((offset[i] - offset[i - 1]) * duration).toBeLessThan(1)
            }
        }
        expect(jumps).toBe(2)
    })

    it("keeps every repeat of a short animation that repeats many times", async () => {
        const element = document.createElement("div")

        const [x] = animateElement(
            element,
            { x: [0, 100] },
            { duration: 0.1, ease: "linear", repeat: 199 }
        )
        await nextFrame()

        /**
         * The WAAPI animation is built from when it's committed, which can
         * be later than the animation started if the first frame is slow.
         */
        const [animation] = running(element)
        const built = animation.startTime! - x.startTime!
        expect(xAt(animation, 150 - built)).toBeCloseTo(50, -1)
        expect(xAt(animation, 10_050 - built)).toBeCloseTo(50, -1)
    })

    it("keeps keyframes that return to where they started", async () => {
        const element = document.createElement("div")

        frame.update(() => {
            animateElement(
                element,
                { x: [0, 100, 0, 100, 0] },
                { duration: 0.1, ease: "linear" }
            )
        })
        await nextFrame()
        await nextFrame()

        const [animation] = running(element)
        expect(animation).toBeDefined()
        expect(xAt(animation, 25)).toBeCloseTo(100, -1)
        expect(xAt(animation, 50)).toBeCloseTo(0, -1)
        expect(xAt(animation, 75)).toBeCloseTo(100, -1)
    })

    /**
     * A value that ends where it started can't follow a shared easing, as
     * its progress has no range to be a fraction of. Built a little after
     * it starts, or from a float residue like -1e-30, it ends a tiny way
     * from where it started. Dividing by that would stretch the easing to
     * huge values (like linear(0, -5e+27, ...)), and Chromium's compositor
     * stops painting the element. The round trip must be in the keyframes
     * instead.
     */
    describe("keeps a round trip in the keyframes", () => {
        const readY = (transform: string) =>
            parseFloat(transform.match(/translateY\((.+?)px\)/)![1])

        const expectRoundTrip = (element: Element) => {
            const [{ keyframes, options }] = running(element)
            const ys = keyframes.transform.map(readY)
            const easing = options.easing as string

            expect(Math.min(...ys)).toBeCloseTo(-18, 0)
            if (easing.startsWith("linear(")) {
                for (const item of easing.slice(7, -1).split(",")) {
                    expect(Math.abs(parseFloat(item))).toBeLessThan(2)
                }
            }
        }

        /**
         * Start in a frame, so the build uses the same timestamp as the
         * start. A slow first frame would otherwise build it far enough in
         * that it's no longer a round trip. A negative delay builds it a
         * fixed time after it starts.
         */
        it.each([
            ["built just after it starts", [0, -18, 0], -0.005],
            ["from a float residue", [-1e-30, -18, 0], 0],
        ])("%s", async (_, y, delay) => {
            const element = document.createElement("div")

            frame.update(() => {
                animateElement(
                    element,
                    { y },
                    { duration: 1.2, ease: "easeInOut", delay }
                )
            })
            await nextFrame()

            expectRoundTrip(element)
        })

        it("from a float residue when it repeats forever", async () => {
            const element = document.createElement("div")

            frame.update(() => {
                animateElement(
                    element,
                    { y: [-1e-30, -18, 0] },
                    {
                        duration: 1.2,
                        ease: "easeInOut",
                        repeat: Infinity,
                        repeatDelay: 0.9,
                        delay: 0.66,
                    }
                )
            })
            await nextFrame()

            expectRoundTrip(element)
        })
    })

    it("doesn't hide a transform bound with styleEffect", async () => {
        const element = document.createElement("div")
        styleEffect(element, { transform: motionValue("rotate(45deg)") })

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()

        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toContain("rotate(45deg)")
    })

    it("stays on the main thread when linear() easing isn't supported", async () => {
        supportsFlags.linearEasing = false
        const element = document.createElement("div")

        animateElement(element, { x: [0, 100] }, { duration: 0.2 })
        await nextFrame()
        await nextFrame()
        supportsFlags.linearEasing = undefined

        expect(animations.filter((a) => a.element === element)).toHaveLength(0)
        expect(element.style.transform).toMatch(/translateX/)
    })

    it("leaves out transforms that aren't animating at their default", async () => {
        const element = document.createElement("div")

        animateElement(element, { rotate: 0, scale: 2 }, { duration: 0 })
        await nextFrame()
        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()

        const [{ keyframes }] = running(element)
        for (const transform of keyframes.transform) {
            expect(transform).not.toContain("rotate(")
            expect(transform).toContain("scale(2)")
        }
    })

    it("leaves out static transforms at their default when they have units", async () => {
        const element = document.createElement("div")
        styleEffect(element, {
            y: motionValue("0px"),
            rotate: motionValue("0deg"),
            scaleY: motionValue("1"),
            rotateX: motionValue("10deg"),
        })

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()

        const [{ keyframes }] = running(element)
        for (const transform of keyframes.transform) {
            expect(transform).toMatch(
                /^translateX\([\d.]+px\) rotateX\(10deg\) $/
            )
        }
    })

    it("returns to the compositor after a scroll-linked animation ends", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        const [scrollLinked] = animateElement(
            element,
            { y: [0, 100] },
            { duration: 1 }
        )
        await nextFrame()
        scrollLinked.attachTimeline({ observe: () => () => {} } as any)
        await nextFrame()
        expect(running(element)).toHaveLength(0)

        scrollLinked.stop()
        await nextFrame()
        await nextFrame()
        expect(running(element)).toHaveLength(1)
    })

    it("stays on the main thread for SVG elements", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "rect"
        )

        animateElement(element, { x: [0, 100] }, { duration: 1 })
        await nextFrame()

        expect(animations.filter((a) => a.element === element)).toHaveLength(0)
    })

    it("leaves the element's transform to its caller once stopped", async () => {
        const element = document.createElement("div")

        const animations = animateElement(
            element,
            { x: [0, 100], scale: [1, 2] },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()
        for (const animation of animations) {
            animation.pause()
            animation.time = 0.5
        }
        await nextFrame()

        for (const animation of animations) animation.stop()

        /**
         * It stops where it was, without waiting for a frame.
         */
        expect(running(element)).toHaveLength(0)
        expect(element.style.transform).toBe("translateX(50px) scale(1.5)")

        element.style.transform = "translateX(-40px)"
        await nextFrame()
        await nextFrame()

        expect(element.style.transform).toBe("translateX(-40px)")
    })

    it("keeps an animation that starts as another is stopped from its onPlay", async () => {
        const element = document.createElement("div")

        const [x] = animateElement(
            element,
            { x: [0, 100], scale: [1, 2] },
            { duration: 1 }
        )
        await nextFrame()

        const [y] = animateElement(
            element,
            { y: [0, 100] },
            { duration: 0.1, onPlay: () => x.stop() }
        )
        await nextFrame()

        await y.finished
        await nextFrame()
        expect(element.style.transform).toContain("translateY(100px)")
    })

    describe("keyframes that move in one span, as a sequence makes", () => {
        it("use two keyframes and that span's easing", async () => {
            const element = document.createElement("div")
            const start = performance.now()

            animateElement(
                element,
                { x: [0, 0, 100, 100], rotate: [0, 0, 45, 45] },
                {
                    duration: 1,
                    times: [0, 0.05, 0.55, 1],
                    ease: ["linear", "easeOut", "linear"],
                }
            )
            await nextFrame()

            const [{ keyframes, options, startTime }] = running(element)
            expect(running(element)).toHaveLength(1)
            expect(keyframes.transform).toEqual([
                "translateX(0px) rotate(0deg) ",
                "translateX(100px) rotate(45deg) ",
            ])
            expect(options.easing).toBe("ease-out")
            expect(options.fill).toBe("both")
            expect(options.duration).toBeCloseTo(500, 0)
            // It holds its last keyframe until the animation ends.
            expect(options.endDelay).toBeCloseTo(450, 0)
            expect(Math.abs(startTime! - start - 50)).toBeLessThan(20)
        })

        it("finish when the whole animation ends", async () => {
            const element = document.createElement("div")
            const start = performance.now()

            await Promise.all(
                animateElement(
                    element,
                    { x: [0, 100, 100] },
                    { duration: 0.2, times: [0, 0.25, 1] }
                )
            )

            expect(performance.now() - start).toBeGreaterThan(180)
            expect(element.style.transform).toBe("translateX(100px)")
        })

        it("aren't built until shortly before they start moving", async () => {
            const element = document.createElement("div")
            const start = performance.now()

            const animation = animateElement(
                element,
                { x: [0, 0, 100, 100], y: [20, 20, 50, 50] },
                { duration: 1, times: [0, 0.5, 0.75, 1], ease: "linear" }
            )
            await nextFrame()

            /**
             * Until then, it holds where it starts as an inline style.
             */
            expect(running(element)).toHaveLength(0)
            expect(element.style.transform).toBe("translateY(20px)")

            await wait(450 - (performance.now() - start))
            await nextFrame()

            expect(running(element)).toHaveLength(1)
            const [{ keyframes, options, startTime }] = running(element)
            expect(keyframes.transform).toEqual([
                "translateX(0px) translateY(20px) ",
                "translateX(100px) translateY(50px) ",
            ])
            expect(options.duration).toBeCloseTo(250, 0)
            // It starts when the animation reaches its keyframe.
            expect(Math.abs(startTime! - start - 500)).toBeLessThan(20)

            await Promise.all(animation)
            expect(element.style.transform).toBe(
                "translateX(100px) translateY(50px)"
            )
        })

        it("are built together when they start close together", async () => {
            const [a, b, c] = [0, 1, 2].map(() => document.createElement("div"))
            const now = performance.now()

            /**
             * Builds are batched into windows of 100ms. a and b start
             * in one window, c in the next.
             */
            const window = Math.ceil(now / 100) * 100 + 300
            const animate = (element: HTMLElement, start: number) =>
                animateElement(
                    element,
                    { x: [0, 100] },
                    { duration: 0.2, delay: (start - now) / 1000 }
                )
            const animations = [
                ...animate(a, window + 30),
                ...animate(b, window + 70),
                ...animate(c, window + 130),
            ]

            while (!running(a).length) await nextFrame()

            expect(running(b)).toHaveLength(1)
            expect(running(c)).toHaveLength(0)
            /**
             * b still starts on time, unless a busy machine ran the
             * window's build after b's start. Then it was also after a's
             * start, so a starts when it was built, and so does b.
             */
            const { startTime } = running(b)[0]
            expect(startTime!).toBeGreaterThan(window + 70 - 20)
            expect(startTime!).toBeLessThan(
                Math.max(window + 70, running(a)[0].startTime!) + 20
            )

            animations.forEach((animation) => animation.stop())
        })

        it("are built when played after a pause while waiting to start", async () => {
            const element = document.createElement("div")

            const animation = animateElement(
                element,
                { x: [0, 0, 100] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await nextFrame()
            expect(running(element)).toHaveLength(0)

            animation.forEach((a) => a.pause())
            await nextFrame()
            animation.forEach((a) => (a.time = 0.6))
            await nextFrame()
            expect(running(element)).toHaveLength(0)
            expect(readX(element.style.transform)).toBeCloseTo(20, 0)

            const playedAt = performance.now()
            animation.forEach((a) => a.play())
            await nextFrame()

            const [waapi] = running(element)
            expect(xAt(waapi, 0)).toBeCloseTo(0, 0)
            expect(xAt(waapi, 500)).toBeCloseTo(100, 0)
            /**
             * It started moving 100ms before it was played. Compare with
             * the time of play(), not after the frame wait, which is
             * longer on a busy machine.
             */
            expect(Math.abs(waapi.startTime! - playedAt + 100)).toBeLessThan(20)
        })

        it("pause and play while waiting to start without rebuilding", async () => {
            const element = document.createElement("div")

            const animation = animateElement(
                element,
                { x: [0, 0, 100], y: [0, 0, 50] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await nextFrame()
            const sync = jest.spyOn(ValueTrack.prototype, "sync")

            animation.forEach((a) => a.pause())
            await nextFrame()
            const pausedAt = animation[0].time
            await wait(100)
            animation.forEach((a) => a.play())
            const playedAt = performance.now()
            await nextFrame()

            // Nothing moves until the tween starts, so there's nothing to
            // rebuild or write.
            expect(sync).not.toHaveBeenCalled()
            expect(created(element)).toHaveLength(0)
            expect(element.style.transform).toBe("none")

            // It's built shortly before it starts, later by the pause.
            await wait(350 - pausedAt * 1000 - (performance.now() - playedAt))
            const [waapi] = await untilRunning(element, 400)
            expect(xAt(waapi, 0)).toBeCloseTo(0, 0)
            expect(xAt(waapi, 500)).toBeCloseTo(100, 0)
            expect(
                Math.abs(waapi.startTime! - playedAt - (500 - pausedAt * 1000))
            ).toBeLessThan(20)
        })

        it("build on time when seeked while paused waiting to start", async () => {
            const element = document.createElement("div")

            const animation = animateElement(
                element,
                { x: [0, 0, 100], y: [0, 0, 50] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await nextFrame()
            animation.forEach((a) => a.pause())
            await nextFrame()
            animation.forEach((a) => (a.time = 0.35))
            await nextFrame()
            animation.forEach((a) => a.play())
            const playedAt = performance.now()

            // The tween now starts 150ms after play, so it's built well
            // before the wait it was first built to wake after.
            const [waapi] = await untilRunning(element, 200)
            expect(waapi).toBeDefined()
            expect(Math.abs(waapi.startTime! - playedAt - 150)).toBeLessThan(20)
        })

        it("build on time when sped up while paused waiting to start", async () => {
            const element = document.createElement("div")

            const animation = animateElement(
                element,
                { x: [0, 0, 100], y: [0, 0, 50] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await nextFrame()
            animation.forEach((a) => a.pause())
            await nextFrame()
            animation.forEach((a) => (a.speed = 4))
            await nextFrame()
            const pausedAt = animation[0].time
            animation.forEach((a) => a.play())
            const playedAt = performance.now()
            const startIn = (500 - pausedAt * 1000) / 4

            const [waapi] = await untilRunning(element, startIn + 30)
            expect(waapi).toBeDefined()
            expect(
                Math.abs(waapi.startTime! - playedAt - startIn)
            ).toBeLessThan(20)
        })

        it("stop waiting to start when stopped", async () => {
            const element = document.createElement("div")

            /**
             * Builds are batched up to one build-ahead early, so start
             * far enough out that none can be due before the stop.
             */
            const animation = animateElement(
                element,
                { x: [0, 0, 100] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await nextFrame()
            animation.forEach((a) => a.stop())
            await wait(600)
            await nextFrame()

            expect(created(element)).toHaveLength(0)
        })

        it("pause and play once built, before they start, without rebuilding", async () => {
            const element = document.createElement("div")
            const start = performance.now()

            const animation = animateElement(
                element,
                { x: [0, 0, 100], y: [0, 0, 50] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await wait(350 - (performance.now() - start))
            const [waapi] = await untilRunning(element, 140)
            const startTime = waapi.startTime!
            // Built, but not moving yet.
            expect(xAt(waapi, performance.now() - startTime)).toBe(0)

            /**
             * Timed with the clock the animation holds and resumes on. It's
             * the frame's, which on a busy machine can be a frame or more
             * behind performance.now() by a different amount at each call.
             */
            animation.forEach((a) => a.pause())
            const pausedAt = time.now()
            await nextFrame()
            expect(waapi.playState).toBe("paused")
            expect(waapi.currentTime).toBeLessThan(500)

            await wait(100)
            animation.forEach((a) => a.play())
            const paused = time.now() - pausedAt
            await nextFrame()

            expect(created(element)).toEqual([waapi])
            expect(waapi.playState).toBe("running")
            // It starts later by as long as it was paused.
            expect(
                Math.abs(waapi.startTime! - startTime - paused)
            ).toBeLessThan(20)
        })

        it("use two keyframes and a traced easing WAAPI can't run", async () => {
            const element = document.createElement("div")

            animateElement(
                element,
                { x: [0, 0, 100, 100], y: [0, 0, 50, 50] },
                { duration: 1, times: [0, 0.05, 0.55, 1], ease: "backOut" }
            )
            await nextFrame()

            const [{ keyframes, options }] = running(element)
            expect(running(element)).toHaveLength(1)
            expect(keyframes.transform).toEqual([
                "translateX(0px) translateY(0px) ",
                "translateX(100px) translateY(50px) ",
            ])
            const easing = options.easing as string
            expect(easing).toMatch(/^linear\(/)
            // backOut overshoots its target.
            expect(linearAt(easing, 0.5)).toBeGreaterThan(1)
            expect(linearAt(easing, 1)).toBeCloseTo(1, 3)
            expect(options.endDelay).toBeCloseTo(450, 0)
        })

        it("share an easing that's the same curve as different functions", async () => {
            const element = document.createElement("div")

            /**
             * As a sequence makes a spring's easing for each value.
             */
            for (const keyframes of [
                { x: [0, 0, 100, 100] },
                { rotate: [0, 0, 90, 90] },
            ]) {
                animateElement(element, keyframes, {
                    duration: 1,
                    times: [0, 0.3, 0.8, 1],
                    ease: [(p) => p, (p) => p * p, (p) => p],
                })
            }
            await nextFrame()
            // Built shortly before it starts.
            expect(running(element)).toHaveLength(0)
            await wait(250)
            await nextFrame()

            const [{ keyframes, options }] = running(element)
            expect(keyframes.transform).toHaveLength(2)
            expect(options.duration).toBeCloseTo(500, 0)
            expect(linearAt(options.easing as string, 0.5)).toBeCloseTo(0.25, 2)
        })

        it("follow an easing that doesn't start at 0 or end at 1", async () => {
            const element = document.createElement("div")

            animateElement(
                element,
                { x: [0, 100] },
                { duration: 1, ease: () => 0.5 }
            )
            await nextFrame()

            const [waapi] = running(element)
            for (const ms of [0, 300, 700, 990]) {
                expect(xAt(waapi, ms)).toBeCloseTo(50, 0)
            }
        })

        it("trace an easing once for every element that shares it", async () => {
            const ease = jest.fn((p: number) => p * p)

            for (let i = 0; i < 20; i++) {
                animateElement(
                    document.createElement("div"),
                    { x: [0, 0, 100], rotate: [0, 0, 90] },
                    { duration: 1, times: [0, 0.05, 1], ease }
                )
            }
            await nextFrame()

            /**
             * Once at every 10ms of the first element's tween, then only
             * where each element's keyframes are sampled.
             */
            expect(ease.mock.calls.length).toBeLessThan(300)
        })

        it("trace an easing WAAPI can't run", async () => {
            const element = document.createElement("div")

            animateElement(
                element,
                { x: [0, 0, 100] },
                {
                    duration: 1,
                    times: [0, 0.05, 1],
                    ease: [(p) => p, (p) => p * p],
                }
            )
            await nextFrame()

            const [{ options }] = running(element)
            expect(options.easing).toMatch(/^linear\(/)
        })
    })

    it("doesn't write the element's style when it starts", async () => {
        const element = document.createElement("div")

        animateElement(element, { x: 100, y: 50 }, { duration: 1 })
        await nextFrame()
        await nextFrame()

        expect(running(element)).toHaveLength(1)
        expect(element.getAttribute("style")).toBe(null)
    })

    describe("on a native scroll timeline", () => {
        beforeAll(() => {
            supportsFlags.scrollTimeline = true
        })

        afterAll(() => {
            supportsFlags.scrollTimeline = undefined
        })

        it("composes every transform into one WAAPI animation on the timeline", async () => {
            const element = document.createElement("div")
            const scrollTimeline = {}
            const timeline = { timeline: scrollTimeline, observe: jest.fn() }

            const animation = animateElement(
                element,
                { x: [0, 100], rotate: [0, 90] },
                { ease: "linear", duration: 1 }
            )
            animation.forEach((a) => a.attachTimeline(timeline as any))
            await nextFrame()

            const native = created(element).filter(
                (a) => a.timeline === scrollTimeline
            )
            expect(native).toHaveLength(1)
            expect(native[0].keyframes!.transform).toEqual([
                "translateX(0px) rotate(0deg) ",
                "translateX(100px) rotate(90deg) ",
            ])
            expect(native[0].play).toHaveBeenCalled()
            expect(timeline.observe).not.toHaveBeenCalled()
            animation.forEach((a) => a.stop())
        })

        it("doesn't split a span of one value at another's keyframe", async () => {
            const element = document.createElement("div")
            const scrollTimeline = {}
            const timeline = {
                timeline: scrollTimeline,
                observe: jest.fn(() => () => {}),
            }

            const animation = animateElement(
                element,
                { x: [0, 100, 0], y: [0, 50] },
                { ease: "linear", duration: 1 }
            )
            animation.forEach((a) => a.attachTimeline(timeline as any))
            await nextFrame()

            /**
             * Its value at the split would be read from the scroll
             * position, not the timeline's offset, so it follows the
             * timeline from JS instead.
             */
            const native = created(element).filter(
                (a) =>
                    a.timeline === scrollTimeline && !a.cancel.mock.calls.length
            )
            expect(native).toHaveLength(0)
            expect(timeline.observe).toHaveBeenCalled()
            animation.forEach((a) => a.stop())
        })

        it("follows the timeline from JS if other values don't follow it", async () => {
            const element = document.createElement("div")
            const timeline = { timeline: {}, observe: jest.fn(() => () => {}) }

            const [x] = animateElement(
                element,
                { x: [0, 100] },
                { ease: "linear", duration: 1 }
            )
            const [y] = animateElement(
                element,
                { y: [0, 100] },
                { ease: "linear", duration: 1 }
            )
            x.attachTimeline(timeline as any)
            await nextFrame()

            expect(timeline.observe).toHaveBeenCalledTimes(1)
            x.stop()
            y.stop()
        })
    })

    describe("played backwards", () => {
        it("stays on WAAPI and finishes at its start", async () => {
            const element = document.createElement("div")
            const [x] = animateElement(
                element,
                { x: [0, 100] },
                { duration: 0.4, ease: "linear" }
            )
            await nextFrame()
            await wait(150)

            x.speed = -1
            await nextFrame()
            expect(running(element)).toHaveLength(1)

            await Promise.race([x.finished, wait(1000)])
            expect(x.state).toBe("finished")
            expect(x.time).toBe(0)
        })

        it("holds a value waiting to start, on no thread, until it finishes", async () => {
            const element = document.createElement("div")
            /**
             * Holds, then moves, as each value of a sequence does.
             */
            const [x] = animateElement(
                element,
                { x: [0, 0, 100] },
                { duration: 1, times: [0, 0.5, 1], ease: "linear" }
            )
            await nextFrame()
            await wait(30)

            x.speed = -1
            await nextFrame()
            const style = element.style.transform
            await nextFrame()
            await nextFrame()
            expect(running(element)).toHaveLength(0)
            expect(element.style.transform).toBe(style)

            await Promise.race([x.finished, wait(1000)])
            expect(x.state).toBe("finished")
        })
    })

    describe("with one spring", () => {
        it("compose into two keyframes and one easing", async () => {
            const element = document.createElement("div")

            animateElement(
                element,
                { x: [0, 100], y: [0, 50], rotate: [0, 45] },
                { type: "spring", stiffness: 200, damping: 10 }
            )
            const [animation] = await untilRunning(element, 500)

            /**
             * Many sampled keyframes are slow for the browser to parse
             * on the first frame, for each element.
             */
            expect(animation.keyframes.transform).toHaveLength(2)
            expect(animation.options.easing).toMatch(/^linear\(/)
            expect(animation.keyframes.transform[1].trim()).toBe(
                "translateX(100px) translateY(50px) rotate(45deg)"
            )
        })

        it("move with only a velocity, between equal keyframes", async () => {
            const element = document.createElement("div")

            animateElement(
                element,
                { scale: [1, 1] },
                { type: "spring", velocity: 50, stiffness: 700, damping: 80 }
            )
            await wait(100)
            await nextFrame()

            const scales = [
                element.style.transform,
                ...created(element).flatMap(
                    ({ keyframes }) => keyframes?.transform || []
                ),
            ].map((t) => parseFloat(/scale\(([\d.]+)/.exec(t)?.[1] || "1"))

            expect(Math.max(...scales)).toBeGreaterThan(1.05)
        })

        it("keep the velocity they start with", async () => {
            const element = document.createElement("div")

            animateElement(
                element,
                { x: [0, 100] },
                { type: "spring", velocity: 2000 }
            )
            const [animation] = await untilRunning(element, 500)

            /**
             * At 2px a ms. A spring from rest moves well under 1px in
             * its first 10ms.
             */
            expect(xAt(animation, 10)).toBeGreaterThan(10)
        })
    })

    describe("alongside styles that repaint every frame", () => {
        const transforms = (element: Element) =>
            running(element).filter(({ keyframes }) => keyframes.transform)

        const elements = (count: number) =>
            Array.from({ length: count }, () => document.createElement("div"))

        /**
         * Elements that repaint are counted across the page, so each
         * test's animations are stopped before the next.
         */
        const started: Array<{ stop: VoidFunction }> = []
        const animateBox = (...args: Parameters<typeof animateElement>) => {
            const animations = animateElement(...args)
            started.push(...animations)
            return animations
        }

        /**
         * How late a timer runs is how the rule finds a blocked main
         * thread, and on a machine that runs other suites at the same
         * time it runs late whatever these tests do. So the timer is held
         * unless a test blocks the main thread itself.
         */
        let probes: VoidFunction[] = []
        let timeouts: jest.SpyInstance | undefined
        const freeThread = () => {
            const setTimer = globalThis.setTimeout
            timeouts = jest
                .spyOn(globalThis, "setTimeout")
                .mockImplementation(((
                    callback: VoidFunction,
                    ...args: [number?]
                ) =>
                    callback.name === "probe"
                        ? probes.push(callback)
                        : setTimer(callback, ...args)) as typeof setTimeout)
        }
        const measureThread = () => {
            timeouts?.mockRestore()
            timeouts = undefined
        }

        beforeEach(freeThread)

        afterEach(async () => {
            started.forEach((animation) => animation.stop())
            started.length = 0
            for (let i = 0; i < 3; i++) await nextFrame()
            measureThread()

            /**
             * With no frames left to compare, a held timer ends itself.
             */
            probes.forEach((probe) => probe())
            probes = []
        })

        it("stay on the compositor for a few elements", async () => {
            const boxes = elements(repaintLimit - 1)

            for (const element of boxes) {
                animateBox(
                    element,
                    { x: [0, 100], borderRadius: ["0px", "10px"] },
                    { duration: 1, ease: "linear" }
                )
            }
            await untilRunning(boxes[0], 500)
            await wait(50)
            await nextFrame()

            /**
             * Up to here, a layer for each costs about the same as
             * repainting them together, and keeps the transform smooth
             * while the main thread is busy.
             */
            for (const element of boxes) {
                expect(transforms(element)).toHaveLength(1)
            }
        })

        it("build once for a few elements", async () => {
            const boxes = elements(repaintLimit - 1)

            for (const element of boxes) {
                animateBox(
                    element,
                    { x: [0, 100], borderRadius: ["0px", "10px"] },
                    { duration: 1, ease: "linear" }
                )
            }
            await untilRunning(boxes[0], 500)
            for (let i = 0; i < 5; i++) await nextFrame()

            /**
             * Repainting every frame doesn't rebuild the WAAPI animation.
             */
            for (const element of boxes) {
                expect(
                    created(element).filter(
                        ({ keyframes }) => keyframes?.transform
                    )
                ).toHaveLength(1)
            }
        })

        it("run on the main thread for many elements", async () => {
            const boxes = elements(repaintLimit)

            for (const element of boxes) {
                animateBox(
                    element,
                    { x: [0, 100], borderRadius: ["0px", "10px"] },
                    { duration: 1, ease: "linear" }
                )
            }
            await nextFrame()
            await nextFrame()
            const first = boxes[0].style.transform
            await wait(50)
            await nextFrame()

            /**
             * Each would be rastered on its own layer every frame, which
             * costs more than rastering them together.
             */
            for (const element of boxes) {
                expect(transforms(element)).toHaveLength(0)
            }
            expect(readX(boxes[0].style.transform)).toBeGreaterThan(
                readX(first)
            )
        })

        it("never build a compositor transform for many elements when the same call repaints", async () => {
            const boxes = elements(repaintLimit)

            for (const element of boxes) {
                animateBox(
                    element,
                    {
                        x: [0, 100],
                        opacity: [0, 1],
                        borderRadius: ["0px", "10px"],
                    },
                    { duration: 1 }
                )
            }
            await wait(150)
            await nextFrame()

            /**
             * Building it only to tear it down on the first paint costs
             * a frame for each element at startup.
             */
            for (const element of boxes) {
                expect(
                    created(element).filter(
                        ({ keyframes }) => keyframes?.transform
                    )
                ).toHaveLength(0)
            }
        })

        it("elements that only move run on the main thread while many others move and repaint", async () => {
            const painters = elements(repaintLimit)
            const movers = elements(3)

            for (const element of movers) {
                animateBox(
                    element,
                    { x: [0, 100] },
                    { duration: 1, ease: "linear" }
                )
            }
            await untilRunning(movers[0], 500)
            for (const element of painters) {
                animateBox(
                    element,
                    { x: [0, 100], borderRadius: ["0px", "10px"] },
                    { duration: 1, ease: "linear" }
                )
            }
            await nextFrame()
            await nextFrame()
            const first = movers[0].style.transform
            await wait(50)
            await nextFrame()

            /**
             * A layer that moves over an element that repaints makes the
             * browser give that element a layer too, so each is rastered
             * on its own again.
             */
            for (const element of movers) {
                expect(transforms(element)).toHaveLength(0)
            }
            expect(readX(movers[0].style.transform)).toBeGreaterThan(
                readX(first)
            )
        })

        it("elements that only move run on the main thread while many others only repaint", async () => {
            const painters = elements(repaintLimit)
            const movers = elements(3)

            for (const element of painters) {
                animateBox(
                    element,
                    { borderRadius: ["0px", "10px"] },
                    { duration: 1, ease: "linear" }
                )
            }
            for (const element of movers) {
                animateBox(
                    element,
                    { x: [0, 100] },
                    { duration: 1, ease: "linear" }
                )
            }
            await nextFrame()
            await nextFrame()
            await wait(50)
            await nextFrame()

            for (const element of movers) {
                expect(transforms(element)).toHaveLength(0)
            }
            expect(readX(movers[0].style.transform)).toBeGreaterThan(0)
        })

        it("elements that only move stay on the compositor while a few others repaint", async () => {
            const painters = elements(repaintLimit - 1)
            const movers = elements(3)

            for (const element of painters) {
                animateBox(
                    element,
                    { borderRadius: ["0px", "10px"] },
                    { duration: 1, ease: "linear" }
                )
            }
            for (const element of movers) {
                animateBox(
                    element,
                    { x: [0, 100] },
                    { duration: 1, ease: "linear" }
                )
            }
            await untilRunning(movers[0], 500)
            await wait(50)
            await nextFrame()

            for (const element of movers) {
                expect(transforms(element)).toHaveLength(1)
            }
        })

        it("elements that only move go back to the compositor when the others stop repainting", async () => {
            const painters = elements(repaintLimit)
            const movers = elements(3)

            for (const element of movers) {
                animateBox(element, { x: [0, 100] }, { duration: 2 })
            }
            await untilRunning(movers[0], 500)
            for (const element of painters) {
                animateBox(
                    element,
                    { borderRadius: ["0px", "10px"] },
                    { duration: 0.1 }
                )
            }
            await wait(50)
            await nextFrame()

            for (const element of movers) {
                expect(transforms(element)).toHaveLength(0)
            }

            await wait(200)
            await nextFrame()
            await nextFrame()

            for (const element of movers) {
                expect(transforms(element)).toHaveLength(1)
            }
        })

        it("move back to the compositor when the elements stop repainting", async () => {
            const boxes = elements(repaintLimit)

            for (const element of boxes) {
                animateBox(element, { x: [0, 100] }, { duration: 2 })
            }
            await untilRunning(boxes[0], 500)

            for (const element of boxes) {
                animateBox(
                    element,
                    { borderRadius: ["0px", "10px"] },
                    { duration: 0.1 }
                )
            }
            await wait(50)
            await nextFrame()

            for (const element of boxes) {
                expect(transforms(element)).toHaveLength(0)
            }

            await wait(200)
            await nextFrame()
            await nextFrame()

            /**
             * The rest of the move doesn't need the main thread.
             */
            for (const element of boxes) {
                expect(transforms(element)).toHaveLength(1)
            }
        })

        it("stay on the main thread while a style that changes on few frames animates", async () => {
            const boxes = elements(repaintLimit)

            for (const element of boxes) {
                animateBox(element, { x: [0, 100] }, { duration: 2 })
            }
            await untilRunning(boxes[0], 500)

            /**
             * A colour this close to its target is a new value only every
             * 100ms or so.
             */
            for (const element of boxes) {
                animateBox(
                    element,
                    { backgroundColor: ["#ff0000", "#f80000"] },
                    { duration: 0.8, ease: "linear" }
                )
            }
            await wait(600)
            await nextFrame()

            /**
             * Moving back to the compositor between its changes would
             * rebuild the WAAPI animation every few frames.
             */
            for (const element of boxes) {
                expect(transforms(element)).toHaveLength(0)
                expect(
                    created(element).filter(
                        ({ keyframes }) => keyframes?.transform
                    )
                ).toHaveLength(1)
            }

            await wait(400)
            await nextFrame()
            await nextFrame()

            for (const element of boxes) {
                expect(transforms(element)).toHaveLength(1)
            }
        })

        it("never build a compositor transform when the same call changes a style on few frames", async () => {
            const boxes = elements(repaintLimit)

            for (const element of boxes) {
                animateBox(
                    element,
                    { x: [0, 100], backgroundColor: ["#ff0000", "#f80000"] },
                    { duration: 0.8, ease: "linear" }
                )
            }
            await wait(600)
            await nextFrame()

            for (const element of boxes) {
                expect(
                    created(element).filter(
                        ({ keyframes }) => keyframes?.transform
                    )
                ).toHaveLength(0)
            }
        })

        describe("and a transform on a native scroll timeline", () => {
            beforeAll(() => {
                supportsFlags.scrollTimeline = true
            })

            afterAll(() => {
                supportsFlags.scrollTimeline = undefined
            })

            const scrollTimeline = {}
            const follow = (animations: ReturnType<typeof animateBox>) => {
                const timeline = {
                    timeline: scrollTimeline,
                    observe: jest.fn(() => () => {}),
                }
                animations.forEach((a) => a.attachTimeline(timeline as any))
                return timeline
            }
            const onTimeline = (element: Element) =>
                running(element).filter((a) => a.timeline === scrollTimeline)

            const repaint = () => {
                for (const element of elements(repaintLimit)) {
                    animateBox(
                        element,
                        { borderRadius: ["0px", "10px"] },
                        { duration: 0.1 }
                    )
                }
            }

            /**
             * The compositor moves it with the scroll, which the main
             * thread can't do. And one moved to the main thread couldn't
             * return to its timeline.
             */
            it("stays on its timeline while many other elements repaint", async () => {
                const element = document.createElement("div")
                const timeline = follow(
                    animateBox(
                        element,
                        { x: [0, 100] },
                        { ease: "linear", duration: 1 }
                    )
                )
                await nextFrame()
                expect(onTimeline(element)).toHaveLength(1)

                repaint()
                await wait(50)
                await nextFrame()

                expect(onTimeline(element)).toHaveLength(1)
                expect(timeline.observe).not.toHaveBeenCalled()

                await wait(200)
                await nextFrame()
                await nextFrame()

                expect(onTimeline(element)).toHaveLength(1)
                expect(created(element)).toHaveLength(1)
            })

            it("joins its timeline while many other elements repaint", async () => {
                repaint()
                await nextFrame()
                await nextFrame()

                const element = document.createElement("div")
                const timeline = follow(
                    animateBox(
                        element,
                        { x: [0, 100] },
                        { ease: "linear", duration: 1 }
                    )
                )
                await nextFrame()
                await nextFrame()

                expect(onTimeline(element)).toHaveLength(1)
                expect(timeline.observe).not.toHaveBeenCalled()
            })

            /**
             * It was held on the main thread, and joined its timeline
             * since. The end of the hold has nothing to move back.
             */
            it("isn't built again when the others stop, if it was held before it joined its timeline", async () => {
                repaint()
                await nextFrame()
                await nextFrame()

                const element = document.createElement("div")
                const animations = animateBox(
                    element,
                    { x: [0, 100] },
                    { ease: "linear", duration: 1 }
                )
                await nextFrame()
                await nextFrame()
                expect(running(element)).toHaveLength(0)

                follow(animations)
                await nextFrame()
                await nextFrame()
                expect(onTimeline(element)).toHaveLength(1)

                await wait(250)
                await nextFrame()
                await nextFrame()

                expect(onTimeline(element)).toHaveLength(1)
                expect(created(element)).toHaveLength(1)
            })

            it("stays on its timeline when it's a transform animated directly", async () => {
                const element = document.createElement("div")
                const timeline = follow(
                    animateBox(
                        element,
                        { transform: ["translateX(0px)", "translateX(100px)"] },
                        { ease: "linear", duration: 1 }
                    )
                )
                await nextFrame()
                expect(onTimeline(element)).toHaveLength(1)

                repaint()
                await wait(50)
                await nextFrame()

                expect(onTimeline(element)).toHaveLength(1)
                expect(timeline.observe).not.toHaveBeenCalled()

                await wait(200)
                await nextFrame()
                await nextFrame()

                expect(onTimeline(element)).toHaveLength(1)
                expect(created(element)).toHaveLength(1)
            })

            it("joins its timeline when it's a transform animated directly while many other elements repaint", async () => {
                repaint()
                await nextFrame()
                await nextFrame()

                const element = document.createElement("div")
                follow(
                    animateBox(
                        element,
                        { transform: ["translateX(0px)", "translateX(100px)"] },
                        { ease: "linear", duration: 1 }
                    )
                )
                await nextFrame()
                await nextFrame()
                expect(onTimeline(element)).toHaveLength(1)

                await wait(250)
                await nextFrame()
                await nextFrame()

                /**
                 * Once the others stop, it isn't started again on a
                 * clock.
                 */
                expect(onTimeline(element)).toHaveLength(1)
                expect(running(element)).toHaveLength(1)
            })
        })

        /**
         * Held transforms are remembered so they can return. One that
         * ended is forgotten, with its element, however long the others
         * keep repainting.
         */
        it("forget a held transform when its animation ends", async () => {
            const element = document.createElement("div")
            for (const painter of elements(repaintLimit)) {
                animateBox(
                    painter,
                    { borderRadius: ["0px", "10px"] },
                    { duration: 0.3 }
                )
            }
            await nextFrame()
            await nextFrame()

            const [x] = animateBox(element, { x: [0, 100] }, { duration: 2 })
            await nextFrame()
            await nextFrame()
            expect(transforms(element)).toHaveLength(0)

            const group = groups.transformGroups.get(element)!
            const schedule = jest.spyOn(group, "schedule")
            x.stop()
            schedule.mockClear()

            await wait(400)
            await nextFrame()
            await nextFrame()

            expect(schedule).not.toHaveBeenCalled()
        })

        describe("with transform animated directly", () => {
            const move = { transform: ["translateX(0px)", "translateX(100px)"] }

            it("forgets one held on the main thread when it's stopped", async () => {
                const element = document.createElement("div")
                for (const painter of elements(repaintLimit)) {
                    animateBox(
                        painter,
                        { borderRadius: ["0px", "10px"] },
                        { duration: 0.3 }
                    )
                }
                await nextFrame()
                await nextFrame()

                const [track] = animateBox(element, move, {
                    duration: 2,
                    ease: "linear",
                })
                await nextFrame()
                await nextFrame()
                expect(transforms(element)).toHaveLength(0)

                const schedule = jest.spyOn(track as any, "schedule")
                track.stop()

                await wait(400)
                await nextFrame()
                await nextFrame()

                expect(schedule).not.toHaveBeenCalled()
            })

            it("forgets one held on the main thread when its whole animation is stopped", async () => {
                const element = document.createElement("div")
                for (const painter of elements(repaintLimit)) {
                    animateBox(
                        painter,
                        { borderRadius: ["0px", "10px"] },
                        { duration: 0.3 }
                    )
                }
                await nextFrame()
                await nextFrame()

                const [track] = animateBox(element, move, {
                    duration: 2,
                    ease: "linear",
                })
                await nextFrame()
                await nextFrame()
                expect(transforms(element)).toHaveLength(0)

                const schedule = jest.spyOn(track as any, "schedule")
                ;(track as any).parent.stop()

                await wait(400)
                await nextFrame()
                await nextFrame()

                expect(schedule).not.toHaveBeenCalled()
            })

            it("returns to the compositor where it was held at a speed of 0", async () => {
                const boxes = elements(repaintLimit)
                const tracks = boxes.map((element) =>
                    animateBox(
                        element,
                        { ...move, borderRadius: ["0px", "10px"] },
                        { duration: 10, ease: "linear" }
                    )
                )
                for (let i = 0; i < 3; i++) await nextFrame()
                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }

                await wait(200)
                for (const [track] of tracks) track.speed = 0
                const heldAt = tracks[0][0].time * 1000
                expect(heldAt).toBeGreaterThan(150)

                /**
                 * Nothing repaints now, so the transforms return.
                 */
                for (const track of tracks.flat()) {
                    ;(track as any).name === "borderRadius" && track.stop()
                }
                for (let i = 0; i < 4; i++) await nextFrame()

                const [waapi] = transforms(boxes[0])
                expect(waapi).toBeDefined()
                expect(waapi.playbackRate).toBe(0)
                expect(Math.abs(waapi.currentTime! - heldAt)).toBeLessThan(20)
            })

            it("runs on the main thread for many elements", async () => {
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { ...move, borderRadius: ["0px", "10px"] },
                        { duration: 1, ease: "linear" }
                    )
                }
                await nextFrame()
                await nextFrame()
                const first = boxes[0].style.transform
                await wait(50)
                await nextFrame()

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
                expect(readX(boxes[0].style.transform)).toBeGreaterThan(
                    readX(first)
                )
            })

            it("stays on the compositor for a few elements", async () => {
                const boxes = elements(repaintLimit - 1)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { ...move, borderRadius: ["0px", "10px"] },
                        { duration: 1, ease: "linear" }
                    )
                }
                await wait(50)
                await nextFrame()

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            })

            /**
             * Layers of earlier tests' animations end a few frames after
             * they're stopped.
             */
            const settledLayers = async () => {
                let count = -1
                for (let same = 0; same < 6; same++) {
                    await nextFrame()
                    if (count !== groups.compositorLayers) same = 0
                    count = groups.compositorLayers
                }
                return count
            }

            it("counts as a compositor layer, for the layout layer budget, while WAAPI runs it", async () => {
                const before = await settledLayers()
                const boxes = elements(3)

                for (const element of boxes) {
                    animateBox(element, move, { duration: 0.2, ease: "linear" })
                }
                await nextFrame()
                expect(groups.compositorLayers).toBe(before + 3)

                started[0].stop()
                expect(groups.compositorLayers).toBe(before + 2)

                await wait(300)
                await nextFrame()
                expect(groups.compositorLayers).toBe(before)
            })

            it("doesn't count while it's held on the main thread", async () => {
                const before = await settledLayers()
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { ...move, borderRadius: ["0px", "10px"] },
                        { duration: 1, ease: "linear" }
                    )
                }
                await nextFrame()
                await nextFrame()

                /**
                 * Other tests' layers are held too, so there may be fewer.
                 */
                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
                expect(groups.compositorLayers).toBeLessThanOrEqual(before)
            })

            const held = async () => {
                const boxes = elements(repaintLimit)
                const tracks = boxes.map((element) =>
                    animateBox(
                        element,
                        { ...move, borderRadius: ["0px", "10px"] },
                        { duration: 10, ease: "linear" }
                    )
                )
                await nextFrame()
                await nextFrame()
                await nextFrame()
                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
                return { boxes, tracks }
            }

            it("stays stopped when its animation was stopped on the main thread", async () => {
                const { boxes, tracks } = await held()

                for (const [track] of tracks) (track as any).parent.stop()
                for (let i = 0; i < 4; i++) await nextFrame()

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
            })

            it("leaves no layer when its animation was cancelled on the main thread", async () => {
                const before = await settledLayers()
                const { boxes, tracks } = await held()

                for (const [track] of tracks) (track as any).parent.cancel()
                for (let i = 0; i < 4; i++) await nextFrame()

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
                expect(await settledLayers()).toBe(before)
            })

            it("returns to the compositor at the speed set on the main thread", async () => {
                const { boxes, tracks } = await held()

                for (const [track] of tracks) (track as any).parent.speed = 2
                for (const track of tracks.flat()) {
                    ;(track as any).name === "borderRadius" && track.stop()
                }
                for (let i = 0; i < 4; i++) await nextFrame()

                for (const element of boxes) {
                    const [waapi] = transforms(element)
                    expect(waapi.playbackRate).toBe(2)
                }
            })

            it("returns to the compositor when fewer elements than the limit still repaint", async () => {
                groups.layerLimits.touch = repaintLimit + 1
                const [mover] = elements(1)
                animateBox(mover, move, { duration: 10, ease: "linear" })
                const painters = elements(repaintLimit + 2).map((element) =>
                    animateBox(
                        element,
                        { borderRadius: ["0px", "10px"] },
                        { duration: 10, ease: "linear" }
                    )
                )
                for (let i = 0; i < 4; i++) await nextFrame()
                expect(transforms(mover)).toHaveLength(0)

                painters[0][0].stop()
                painters[1][0].stop()
                for (let i = 0; i < 6; i++) await nextFrame()

                expect(transforms(mover)).toHaveLength(1)
            })

            it("moves to the main thread when many elements start to repaint, and back when they stop", async () => {
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(element, move, { duration: 2, ease: "linear" })
                }
                await nextFrame()
                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }

                for (const element of boxes) {
                    animateBox(
                        element,
                        { borderRadius: ["0px", "10px"] },
                        { duration: 0.1 }
                    )
                }
                await wait(50)
                await nextFrame()
                const first = readX(boxes[0].style.transform)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
                expect(first).toBeGreaterThan(0)

                await wait(200)
                await nextFrame()
                await nextFrame()

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            })
        })

        describe("while the main thread is slow", () => {
            /**
             * Another script blocks the main thread for longer than a
             * frame lasts, between Motion's frames.
             */
            let isBlocking = false
            let timer: ReturnType<typeof setInterval>

            beforeEach(() => {
                measureThread()
                isBlocking = true
                timer = setInterval(() => {
                    if (!isBlocking) return
                    const end = performance.now() + 30
                    while (performance.now() < end);
                }, 1)
            })

            afterEach(() => clearInterval(timer))

            const frames = async (count: number) => {
                for (let i = 0; i < count; i++) await nextFrame()
            }

            it("move back to the compositor, which keeps them smooth", async () => {
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 4, ease: "linear" }
                    )
                }
                await frames(40)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            })

            it("move a transform animated directly back to the compositor", async () => {
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        {
                            transform: ["translateX(0px)", "translateX(100px)"],
                            borderRadius: ["0px", "10px"],
                        },
                        { duration: 4, ease: "linear" }
                    )
                }
                await frames(40)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            })

            it("stay on the main thread when their own frames are what's slow", async () => {
                isBlocking = false

                /**
                 * Other scripts count from a quarter of the frame's own
                 * work. Frames this slow keep that above how late a
                 * timer runs on a machine that's busy with other suites.
                 */
                const slow = () => {
                    const end = performance.now() + 80
                    while (performance.now() < end);
                }
                frame.update(slow, true)
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 6, ease: "linear" }
                    )
                }
                await frames(30)
                cancelFrame(slow)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
            }, 15000)

            const overLimit = async (
                isTouch: boolean,
                count = groups.layerLimits.computer + 1
            ) => {
                media.matches = isTouch
                const boxes = elements(count)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 6, ease: "linear" }
                    )
                }
                await frames(40)

                return [boxes[0], boxes[boxes.length - 1]].map(
                    (element) => transforms(element).length
                )
            }

            it("move to the compositor when more elements than the compositor limit move without touch", async () => {
                expect(await overLimit(false)).toEqual([1, 1])
            }, 30000)

            it("stay on the main thread when more elements than the compositor limit move on a touch device", async () => {
                /**
                 * A phone can't draw this many layers at the display's
                 * rate, blocked main thread or not.
                 */
                expect(await overLimit(true)).toEqual([0, 0])
            }, 30000)

            it("move to the compositor on a touch device past its compositor's limit when blocked for longer than a frame", async () => {
                expect(
                    await overLimit(true, groups.layerLimits.max + 1)
                ).toEqual([1, 1])
            }, 30000)

            it("stay on the compositor on a computer with few enough elements", async () => {
                isBlocking = false
                media.matches = false
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 6, ease: "linear" }
                    )
                }
                await frames(40)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            })

            it("stay on the compositor on a touch device with few enough elements", async () => {
                isBlocking = false
                groups.layerLimits.touch = touchLimit
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 6, ease: "linear" }
                    )
                }
                await frames(40)
                groups.layerLimits.touch = 0

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            })

            it("elements that only move stay on the compositor while few enough others repaint", async () => {
                isBlocking = false
                groups.layerLimits.touch = touchLimit
                const painters = elements(repaintLimit)
                const movers = elements(touchLimit + 1)

                for (const element of painters) {
                    animateBox(
                        element,
                        { borderRadius: ["0px", "10px"] },
                        { duration: 6, ease: "linear" }
                    )
                }
                for (const element of movers) {
                    animateBox(
                        element,
                        { x: [0, 100] },
                        { duration: 6, ease: "linear" }
                    )
                }
                await frames(40)
                groups.layerLimits.touch = 0

                expect(transforms(movers[0])).toHaveLength(1)
                expect(transforms(movers[movers.length - 1])).toHaveLength(1)
            })

            it("run on the main thread on a computer past the compositor limit", async () => {
                /**
                 * Nothing blocks, so the timer is held: a machine busy
                 * with other suites runs it late, which reads as other
                 * scripts.
                 */
                isBlocking = false
                freeThread()
                expect(await overLimit(false)).toEqual([0, 0])
            }, 30000)

            it("return to the main thread once it has time again", async () => {
                const boxes = elements(repaintLimit)

                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 6, ease: "linear" }
                    )
                }
                await frames(40)
                expect(transforms(boxes[0])).toHaveLength(1)

                /**
                 * Nothing blocks from here, so the timer is held again:
                 * a machine busy with other suites runs it late, which
                 * reads as other scripts.
                 */
                isBlocking = false
                freeThread()
                await frames(120)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
            }, 30000)
        })

        describe("while the browser is slow to render them", () => {
            /**
             * JSDOM has no MessageChannel. A message posted from a frame
             * is read once the browser has rendered it, so this one is
             * read after a time spent rendering: long while transforms
             * run on the compositor, as when each repainting element is
             * rastered on its own layer, and short while they run on the
             * main thread, where they're rastered together.
             */
            let renderCost = (_onCompositor: boolean) => 0
            let boxes: HTMLElement[] = []
            const isOnCompositor = () =>
                boxes.some((element) => transforms(element).length)
            class RenderedChannel {
                port1: { onmessage: null | (() => void) } = { onmessage: null }
                port2 = {
                    /**
                     * Read straight after the frame, before any timer, so
                     * the time spent is only rendering.
                     */
                    postMessage: () => {
                        queueMicrotask(() => {
                            const end =
                                performance.now() + renderCost(isOnCompositor())
                            while (performance.now() < end);
                            this.port1.onmessage?.()
                        })
                    },
                }
            }
            const { MessageChannel: channel } = globalThis as any

            beforeAll(() => {
                ;(globalThis as any).MessageChannel = RenderedChannel
            })
            afterAll(() => {
                ;(globalThis as any).MessageChannel = channel
            })
            afterEach(() => {
                renderCost = () => 0
                boxes = []
                groups.layerLimits.touch = 0
            })

            /**
             * Never moved to the main thread: one WAAPI animation each.
             */
            const stayedOnCompositor = (elements: Element[]) => {
                for (const element of elements) {
                    expect(transforms(element)).toHaveLength(1)
                    expect(
                        created(element).filter(
                            ({ keyframes }) => keyframes?.transform
                        )
                    ).toHaveLength(1)
                }
            }

            const frames = async (count: number) => {
                for (let i = 0; i < count; i++) await nextFrame()
            }

            const animateBoxes = (count: number, isTouch = false) => {
                media.matches = isTouch
                boxes = elements(count)
                for (const element of boxes) {
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 10, ease: "linear" }
                    )
                }
                return boxes
            }

            it("run on the main thread on a computer when rendering the layers is what makes frames slow", async () => {
                renderCost = (onCompositor) => (onCompositor ? 40 : 1)
                const boxes = animateBoxes(repaintLimit)
                await frames(60)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
            }, 30000)

            it("run on the main thread on a computer when rendering the layers becomes slow as more transforms start", async () => {
                let isSlow = false
                renderCost = (onCompositor) =>
                    onCompositor && isSlow ? 25 : 1
                const boxes = animateBoxes(repaintLimit)
                await frames(20)
                stayedOnCompositor(boxes)

                /**
                 * Starting them takes a long frame once, which isn't why
                 * the frames after it are late.
                 */
                isSlow = true
                await frames(2)
                const start = () => {
                    const end = performance.now() + 300
                    while (performance.now() < end);
                }
                frame.update(start)
                for (const element of boxes) {
                    animateBox(
                        element,
                        { y: [0, 100] },
                        { duration: 10, ease: "linear" }
                    )
                }
                await frames(60)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }
            }, 30000)

            it("stay on the compositor on a computer when rendering is quick", async () => {
                /**
                 * The timer runs: on a machine busy with other suites,
                 * frames come late with the main thread idle, and only a
                 * late timer shows that the time went to other work.
                 *
                 * Even so, a busy machine can leave this thread waiting
                 * with no late timer, which looks like a slow compositor.
                 * Such a run shows nothing about rendering, so it's run
                 * again, up to three times, and judged once frames came
                 * on time, or on the last try.
                 */
                measureThread()
                renderCost = () => 1
                for (let attempt = 1; ; attempt++) {
                    let count = 0
                    let late = 0
                    let last = 0
                    const watchFrames = ({ timestamp }: { timestamp: number }) => {
                        // The first frames start the animations.
                        ++count > 10 && timestamp - last > 25 && late++
                        last = timestamp
                    }
                    frame.read(watchFrames, true)
                    const boxes = animateBoxes(repaintLimit)
                    await frames(60)
                    cancelFrame(watchFrames)

                    if (late < 2 || attempt === 3) {
                        stayedOnCompositor(boxes)
                        break
                    }

                    started.forEach((animation) => animation.stop())
                    started.length = 0
                    await frames(3)
                }
            }, 60000)

            it("stay on the compositor on a computer when the main thread's own frames are what's slow", async () => {
                renderCost = () => 1
                const slow = () => {
                    const end = performance.now() + 40
                    while (performance.now() < end);
                }
                frame.update(slow, true)
                const boxes = animateBoxes(repaintLimit)
                await frames(60)
                cancelFrame(slow)

                stayedOnCompositor(boxes)
            }, 30000)

            it("stay on the compositor on a computer when other scripts are what makes frames slow", async () => {
                renderCost = () => 1
                measureThread()
                const timer = setInterval(() => {
                    const end = performance.now() + 30
                    while (performance.now() < end);
                }, 1)
                const boxes = animateBoxes(repaintLimit)
                await frames(60)
                clearInterval(timer)

                stayedOnCompositor(boxes)
            }, 30000)

            it("stay on the compositor on a computer when few elements repaint", async () => {
                /**
                 * Up to a phone's limit, a computer's compositor rasters
                 * the layers quickly enough, so the rule isn't watched.
                 */
                groups.layerLimits.touch = touchLimit
                renderCost = (onCompositor) => (onCompositor ? 40 : 1)
                const boxes = animateBoxes(repaintLimit)
                await frames(60)

                stayedOnCompositor(boxes)
            }, 30000)

            it("stay on the compositor on a touch device below its limit when rendering is slow", async () => {
                groups.layerLimits.touch = touchLimit
                renderCost = (onCompositor) => (onCompositor ? 40 : 1)
                const boxes = animateBoxes(repaintLimit, true)
                await frames(60)

                stayedOnCompositor(boxes)
            }, 30000)

            it("return to the compositor on a computer once fewer elements repaint than it watches", async () => {
                /**
                 * Held because the compositor was slow, then most of the
                 * elements stop: as few as are left, it draws them in
                 * time, so they go back to it.
                 */
                media.matches = false
                groups.layerLimits.touch = repaintLimit * 2 - 1
                let isSlow = true
                renderCost = (onCompositor) =>
                    onCompositor && isSlow ? 40 : 1
                boxes = elements(repaintLimit * 2)
                const animations = boxes.map((element) =>
                    animateBox(
                        element,
                        { x: [0, 100], borderRadius: ["0px", "10px"] },
                        { duration: 10, ease: "linear" }
                    )
                )
                await frames(60)
                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(0)
                }

                animations
                    .slice(repaintLimit)
                    .forEach((started) => started.forEach((a) => a.stop()))
                isSlow = false
                await frames(30)

                for (const element of boxes.slice(0, repaintLimit)) {
                    expect(transforms(element)).toHaveLength(1)
                }
            }, 30000)

            it("return to the compositor on a computer when the main thread renders them no faster", async () => {
                renderCost = () => 40
                const boxes = animateBoxes(repaintLimit)
                await frames(90)

                for (const element of boxes) {
                    expect(transforms(element)).toHaveLength(1)
                }
            }, 30000)
        })

        it("stay on the compositor with other composited values", async () => {
            const element = document.createElement("div")

            animateBox(
                element,
                { x: [0, 100], opacity: [0, 1] },
                { duration: 1 }
            )

            expect(await untilRunning(element, 500)).not.toHaveLength(0)
        })

        it("stay on the compositor after a single write of another style", async () => {
            const element = document.createElement("div")
            const color = motionValue("#f00")
            styleEffect(element, { color })

            animateBox(element, { x: [0, 100] }, { duration: 1 })
            await untilRunning(element, 500)
            await wait(150)

            color.set("#00f")
            await nextFrame()
            await nextFrame()

            expect(transforms(element)).toHaveLength(1)
        })
    })

    describe("before keyframes resolve", () => {
        it("are one animation for each value, with no wrapper", () => {
            const element = document.createElement("div")

            const [x] = animateElement(element, { x: 100 }, { duration: 1 })

            expect(x).toBeInstanceOf(ValueTrack)
            x.stop()
        })

        it("resolve their keyframes when their duration is read", async () => {
            const element = document.createElement("div")

            const [x] = animateElement(
                element,
                { x: 100 },
                { duration: 0.5, ease: "linear" }
            )

            expect(x.state).toBe("running")
            expect(x.duration).toBe(0.5)
            expect(x.time).toBe(0)

            const [animation] = await untilRunning(element, 500)
            expect(animation.keyframes.transform.at(-1)).toBe(
                "translateX(100px) "
            )
        })

        it("can be seeked", async () => {
            const element = document.createElement("div")

            const [x] = animateElement(
                element,
                { x: 100 },
                { duration: 1, ease: "linear" }
            )

            x.time = 0.25
            expect(x.time).toBeCloseTo(0.25)
            x.stop()
        })

        it("start nothing if stopped", async () => {
            const element = document.createElement("div")
            const [x] = animateElement(element, { x: 100 }, { duration: 1 })

            x.stop()
            await nextFrame()
            await nextFrame()

            expect(created(element)).toHaveLength(0)
        })
    })
})
describe("review: shared WAAPI animation of transform and opacity", () => {
    it("doesn't share one WAAPI animation between values whose keyframe counts give uneven offsets", async () => {
        const element = document.createElement("div")
        animateElement(
            element,
            {
                transform: [
                    "translateX(0px)",
                    "translateX(90px)",
                    "translateX(0px)",
                ],
                opacity: [0, 1, 0.5, 1],
            },
            { duration: 1, ease: "linear" }
        )
        await nextFrame()

        /**
         * Chrome spaces the merged keyframes of {transform: 3, opacity: 4}
         * evenly (0, .25, .5, .75, 1), so opacity plays at the wrong offsets.
         */
        const shared = created(element).filter(
            (a: any) => a.keyframes?.transform && a.keyframes?.opacity
        )
        expect(shared).toHaveLength(0)
    })

    it("keeps an explicit easing on a native scroll timeline when sharing with a defaulted one", async () => {
        supportsFlags.scrollTimeline = true
        try {
            const element = document.createElement("div")
            const scrollTimeline = {}
            const timeline = { timeline: scrollTimeline, observe: jest.fn(() => () => {}) }
            const animation = animateElement(
                element,
                {
                    transform: ["translateX(0px)", "translateX(90px)"],
                    opacity: [0, 1],
                },
                { duration: 1, opacity: { duration: 1, ease: "easeOut" } } as any
            )
            await nextFrame()
            animation.forEach((a) => a.attachTimeline(timeline as any))
            const withOpacity = created(element).filter(
                (a: any) => a.keyframes?.opacity
            )
            expect(withOpacity).toHaveLength(1)
            /**
             * transform's default ease is flattened to linear, which
             * also flattens opacity's explicit easeOut.
             */
            expect((withOpacity[0] as any).effect.updateTiming).not.toHaveBeenCalledWith({ easing: "linear" })
        } finally {
            supportsFlags.scrollTimeline = undefined
        }
    })

    it("doesn't complete a value that another value's onComplete interrupted", async () => {
        const element = document.createElement("div")
        const onOpacityComplete = jest.fn()
        animateElement(
            element,
            {
                transform: ["translateX(0px)", "translateX(90px)"],
                opacity: [0, 1],
            },
            {
                transform: {
                    duration: 0.1,
                    ease: "linear",
                    onComplete: () =>
                        animateElement(element, { opacity: 0.2 }, { duration: 1 }),
                },
                opacity: {
                    duration: 0.1,
                    ease: "linear",
                    onComplete: onOpacityComplete,
                },
            } as any
        )
        await nextFrame()
        await wait(200)
        await nextFrame()
        expect(onOpacityComplete).not.toHaveBeenCalled()
    })
})
