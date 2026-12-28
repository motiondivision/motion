import { frame, frameData, frameSteps } from "../../frameloop"
import { flushFrame } from "../../frameloop/flush-frame"
import { time } from "../../frameloop/sync-time"
import { MultiValueRef } from "../animate/effects"
import { animateElement } from "../animate/element"

/**
 * JSDOM has no WAAPI, so record the animations Element.animate() makes,
 * and when they start.
 */
interface MockAnimation {
    keyframes: PropertyIndexedKeyframes
    startTime: number | null
    currentTime: number | null
    playbackRate: number
    readonly playState: string
    onfinish: VoidFunction | null
    cancel: VoidFunction
    pause: VoidFunction
    play: VoidFunction
    effect: {
        setKeyframes(keyframes: PropertyIndexedKeyframes): void
        getKeyframes(): Keyframe[]
        updateTiming(): void
        getComputedTiming(): object
    }
}

let animations: MockAnimation[] = []

beforeAll(() => {
    Object.defineProperty(Element.prototype, "animate", {
        configurable: true,
        writable: true,
        value(
            keyframes: PropertyIndexedKeyframes,
            { duration = 0, delay = 0 }: KeyframeAnimationOptions = {}
        ) {
            const animation: MockAnimation = {
                keyframes,
                startTime: null,
                currentTime: null,
                playbackRate: 1,
                /**
                 * Finished once the clock passes its end.
                 */
                get playState() {
                    const { startTime } = animation
                    return startTime === null
                        ? "paused"
                        : clock - startTime >= (duration as number) + delay
                        ? "finished"
                        : "running"
                },
                onfinish: null,
                cancel() {},
                pause() {},
                play() {},
                effect: {
                    setKeyframes(next) {
                        animation.keyframes = next
                    },
                    getKeyframes: () => [],
                    updateTiming() {},
                    getComputedTiming: () => ({}),
                },
            }
            animations.push(animation)
            return animation
        },
    })

    const global = globalThis as any
    global.KeyframeEffect = class {
        constructor(
            public target: Element,
            public keyframes: any,
            public options: any
        ) {}
    }
    global.Animation = class {
        constructor({ target, keyframes, options }: any) {
            return target.animate(keyframes, options)
        }
    }
})

afterAll(() => {
    delete (Element.prototype as any).animate
    delete (globalThis as any).KeyframeEffect
    delete (globalThis as any).Animation
})

/**
 * The page's clock, which work outside a frame reads.
 */
let clock = 0

beforeEach(() => {
    animations = []
    jest.spyOn(performance, "now").mockImplementation(() => clock)
})

afterEach(() => jest.restoreAllMocks())

/**
 * Process a frame at a given time. The clock then holds at that time, so
 * anything started before the next frame starts at it.
 */
function processFrame(timestamp: number) {
    frameData.delta = 1000 / 60
    frameData.timestamp = timestamp
    frameData.isProcessing = true
    time.set((clock = timestamp))
    frameSteps.setup.process(frameData)
    frameSteps.read.process(frameData)
    frameSteps.resolveKeyframes.process(frameData)
    frameSteps.preUpdate.process(frameData)
    frameSteps.update.process(frameData)
    frameSteps.preRender.process(frameData)
    frameSteps.render.process(frameData)
    frameSteps.postRender.process(frameData)
    frameData.isProcessing = false
}

const options = { duration: 0.5, ease: "linear" } as const

/**
 * The page is busy for a while after an animation starts, as with a big
 * React update, so its first frame is long after its start time.
 */
const longTask = (ms: number) => time.set((clock = time.now() + ms))

describe("start time with WAAPI", () => {
    test("a value on WAAPI starts from the first frame after a long task", () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { opacity: [1, 0] },
            options
        )
        longTask(150)
        processFrame(166)

        expect(animations).toHaveLength(1)
        expect(animations[0].startTime).toBe(166)
        animation.stop()
    })

    test("values on WAAPI and the main thread start together after a long task", () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { opacity: [1, 0], height: ["100px", "0px"] },
            options
        )
        longTask(150)
        processFrame(166)

        expect(animations[0].startTime).toBe(166)
        expect(element.style.height).toBe("100px")
        processFrame(266)
        expect(element.style.height).toBe("80px")
        animation.stop()
    })

    test("a flushed frame before the first frame doesn't fix the start time", () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { opacity: [1, 0], height: ["100px", "0px"] },
            options
        )

        // A layout update flushes the frame early, then the page stays busy
        flushFrame()
        longTask(150)
        processFrame(166)

        expect(animations[0].startTime).toBe(166)
        expect(element.style.height).toBe("100px")
        animation.stop()
    })

    test("a flushed frame before the first frame doesn't fix the start time of values all on WAAPI", () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { opacity: [1, 0] },
            options
        )

        flushFrame()
        longTask(150)
        processFrame(166)

        expect(animations[0].startTime).toBe(166)
        animation.stop()
    })

    test("a frame flushed after a long task doesn't sample the animation partway", () => {
        processFrame(0)
        const element = document.createElement("div")
        const onComplete = jest.fn()
        const [animation] = animateElement(
            element,
            { height: ["100px", "0px"] },
            { duration: 0.1, ease: "linear", onComplete }
        )

        longTask(150)
        flushFrame()
        expect(element.style.height).toBe("100px")
        expect(onComplete).not.toHaveBeenCalled()

        // It starts from the flush, which its first frame is soon after
        processFrame(166)
        expect(element.style.height).toBe("84px")
        expect(onComplete).not.toHaveBeenCalled()
        animation.stop()
    })

    test("a transform group starts from the first frame after a long task", async () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { opacity: [1, 0], y: [0, 100] },
            options
        )
        longTask(150)
        await Promise.resolve()
        processFrame(166)

        const composed = animations.find(({ keyframes }) =>
            Array.isArray(keyframes?.transform)
        )
        expect(composed!.startTime).toBe(166)
        animation.stop()
    })

    test("WAAPI values started in a rendered frame keep their start time", () => {
        processFrame(0)
        const element = document.createElement("div")
        let animation: { stop: VoidFunction } | undefined
        frame.update(() => {
            ;[animation] = animateElement(
                element,
                { opacity: [1, 0] },
                options
            )
        })
        processFrame(16)
        longTask(150)
        processFrame(200)

        expect(animations[0].startTime).toBe(16)
        animation!.stop()
    })

    test("a transform group started in a rendered frame keeps its start time", () => {
        processFrame(0)
        const element = document.createElement("div")
        let animation: { stop: VoidFunction } | undefined
        frame.update(() => {
            ;[animation] = animateElement(
                element,
                { opacity: [1, 0], y: [0, 100] },
                options
            )
        })
        processFrame(16)
        longTask(150)
        processFrame(200)

        const composed = animations.find(({ keyframes }) =>
            Array.isArray(keyframes?.transform)
        )
        expect(composed!.startTime).toBe(16)
        animation!.stop()
    })

    test("WAAPI values made in a rendered frame after a long task start then", () => {
        processFrame(0)
        const element = document.createElement("div")
        element.style.opacity = "1"
        document.body.appendChild(element)
        let animation: { stop: VoidFunction } | undefined
        frame.update(() => {
            // Read from the element, so its keyframes resolve next frame
            ;[animation] = animateElement(element, { opacity: 0 }, options)
        })
        processFrame(16)
        longTask(500)
        processFrame(520)

        expect(animations[0].startTime).toBe(520)
        animation!.stop()
        element.remove()
    })

    test("main thread values started in a rendered frame start from their first frame after a long task", () => {
        processFrame(0)
        const element = document.createElement("div")
        let animation: { stop: VoidFunction } | undefined
        frame.postRender(() => {
            ;[animation] = animateElement(
                element,
                { height: ["100px", "0px"] },
                options
            )
        })
        processFrame(16)
        longTask(500)
        processFrame(520)

        expect(element.style.height).toBe("100px")
        animation!.stop()
    })

    test("a value WAAPI finishes during a long task plays from the first frame", () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            {
                opacity: [1, 0],
                height: ["100px", "0px"],
            },
            { ...options, opacity: { duration: 0.03, ease: "linear" } } as any
        )
        const [native] = animations
        longTask(150)
        // Sent as the first frame renders
        native.onfinish?.()
        processFrame(166)

        expect(native.startTime).toBe(150)
        expect(element.style.opacity).not.toBe("0")
        animation.stop()
    })

    test("values on several WAAPI animations that finish during a long task play from the first frame", () => {
        processFrame(0)
        const a = document.createElement("div")
        const b = document.createElement("div")
        // One animation of both elements, as animate([a, b]) makes
        const ref: MultiValueRef = {}
        const transition = { duration: 0.1, ease: "linear" } as const
        const [animation] = animateElement(
            a,
            { opacity: [1, 0] },
            transition,
            undefined,
            ref
        )
        animateElement(b, { opacity: [1, 0] }, transition, undefined, ref)
        ref.animation!.start()
        expect(animations).toHaveLength(2)
        const [na, nb] = animations
        longTask(150)
        // Both finish events are sent as the first frame renders
        na.onfinish?.()
        nb.onfinish?.()
        processFrame(166)

        expect(na.startTime).toBe(150)
        expect(nb.startTime).toBe(150)
        expect(a.style.opacity).not.toBe("0")
        expect(b.style.opacity).not.toBe("0")
        expect(nb.onfinish).not.toBe(null)
        animation.stop()
    })

    test("a value WAAPI finishes soon after its start time finishes", () => {
        processFrame(0)
        const element = document.createElement("div")
        const onComplete = jest.fn()
        const [animation] = animateElement(
            element,
            { opacity: [1, 0] },
            { duration: 0.02, ease: "linear", onComplete }
        )
        const [native] = animations
        longTask(30)
        native.onfinish?.()

        expect(native.startTime).toBe(0)
        expect(onComplete).toHaveBeenCalled()
        expect(element.style.opacity).toBe("0")
        animation.stop()
    })

    test("a short transform group soon after its start time finishes", async () => {
        processFrame(0)
        const element = document.createElement("div")
        const onComplete = jest.fn()
        const [animation] = animateElement(
            element,
            { y: [0, 100] },
            { duration: 0.02, ease: "linear", onComplete }
        )
        longTask(30)
        await Promise.resolve()
        processFrame(35)

        expect(onComplete).toHaveBeenCalled()
        animation.stop()
    })

    test("a short transform group doesn't finish before its first frame after a long task", async () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { y: [0, 100], height: ["0px", "100px"] },
            { duration: 0.1, ease: "linear" }
        )
        longTask(150)
        await Promise.resolve()
        processFrame(166)

        expect(element.style.height).toBe("0px")
        expect(element.style.transform).not.toBe("translateY(100px)")
        const composed = animations.find(({ keyframes }) =>
            Array.isArray(keyframes?.transform)
        )
        expect(composed?.startTime).toBe(166)
        animation.stop()
    })

    test("a first frame soon after its start time keeps the start time", () => {
        processFrame(0)
        const element = document.createElement("div")
        const [animation] = animateElement(
            element,
            { opacity: [1, 0], height: ["100px", "0px"] },
            options
        )
        processFrame(16)

        expect(animations[0].startTime).toBe(0)
        expect(element.style.height).toBe("96.8px")
        animation.stop()
    })
})
