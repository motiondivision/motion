// Ported from packages/motion-dom/src/animation/__tests__/inspect.test.ts
import { frame, frameData, time, JSAnimation, NativeAnimation, NativeAnimationWrapper } from "motion"

const inspectGlobal = globalThis as unknown as {
    __MOTION_INSPECT__?: (record: any) => void
}

function nativeAnimation() {
    return {
        cancel: vi.fn(),
        pause: vi.fn(),
        play: vi.fn(),
        onfinish: null,
        playbackRate: 1,
        currentTime: 0,
        playState: "paused",
        effect: {
            target: document.createElement("div"),
            getComputedTiming: () => ({ duration: 300 }),
            updateTiming: vi.fn(),
        },
    } as unknown as Animation
}

describe("animation inspection", () => {
    afterEach(() => {
        delete inspectGlobal.__MOTION_INSPECT__
        vi.restoreAllMocks()
    })

    test("reports a JavaScript animation once with its resolved options and frame time", () => {
        const inspect = vi.fn()
        inspectGlobal.__MOTION_INSPECT__ = inspect
        time.set(123)
        const animation = new JSAnimation({
            keyframes: [0, 100],
            duration: 400,
            autoplay: false,
        })
        expect(inspect).toHaveBeenCalledTimes(1)
        expect(inspect).toHaveBeenCalledWith(
            expect.objectContaining({
                kind: "animation-start",
                animation,
                options: expect.objectContaining({
                    keyframes: [0, 100],
                    duration: 400,
                }),
                timestamp: 123,
                frameTimestamp: frameData.timestamp,
                frameIsProcessing: frameData.isProcessing,
            })
        )
        animation.stop()
    })

    test("reports native and wrapped animations once after the handle is attached", () => {
        const inspect = vi.fn()
        inspectGlobal.__MOTION_INSPECT__ = inspect
        const native = nativeAnimation()
        const oldAnimate = Element.prototype.animate
        Element.prototype.animate = vi.fn(() => native)
        try {
            const element = document.createElement("div")
            const animation = new NativeAnimation({
                element,
                name: "opacity",
                keyframes: [0, 1],
                duration: 300,
                autoplay: false,
            })
            expect(inspect).toHaveBeenCalledTimes(1)
            const record = inspect.mock.calls[0][0]
            expect(record.kind).toBe("animation-start")
            expect(record.animation).toBe(animation)
            expect(record.options.element).toBe(element)
            expect(record.options.name).toBe("opacity")
            expect(record.options.keyframes).toEqual([0, 1])
            expect(record.options.duration).toBe(300)
            inspect.mockClear()
            const wrapper = new NativeAnimationWrapper(native)
            expect(inspect).toHaveBeenCalledTimes(1)
            expect(inspect.mock.calls[0][0].kind).toBe("animation-start")
            expect(inspect.mock.calls[0][0].animation).toBe(wrapper)
            expect(inspect.mock.calls[0][0].options).toEqual({})
        } finally {
            Element.prototype.animate = oldAnimate
        }
    })

    test("reports native animations with the synced time and frame state", async () => {
        const records: any[] = []
        inspectGlobal.__MOTION_INSPECT__ = (record) => records.push(record)
        const oldAnimate = Element.prototype.animate
        Element.prototype.animate = vi.fn(() => nativeAnimation())
        const start = () =>
            new NativeAnimation({
                element: document.createElement("div"),
                name: "opacity",
                keyframes: [0, 1],
                duration: 300,
                autoplay: false,
            })
        let frameTimestamp = 0
        try {
            time.set(123)
            start()
            await new Promise<void>((resolve) =>
                frame.update(() => {
                    frameTimestamp = frameData.timestamp
                    start()
                    resolve()
                })
            )
        } finally {
            Element.prototype.animate = oldAnimate
        }
        expect(records).toHaveLength(2)
        expect(records[0]).toMatchObject({
            timestamp: 123,
            frameIsProcessing: false,
        })
        expect(frameTimestamp).toBeGreaterThan(0)
        expect(records[1]).toMatchObject({
            timestamp: frameTimestamp,
            frameTimestamp,
            frameIsProcessing: true,
        })
    })

    test("an absent or throwing inspector cannot interrupt animation construction", () => {
        expect(() =>
            new JSAnimation({ keyframes: [0, 1], autoplay: false }).stop()
        ).not.toThrow()
        inspectGlobal.__MOTION_INSPECT__ = () => {
            throw new Error("inspector failed")
        }
        const animation = new JSAnimation({
            keyframes: [0, 1],
            duration: 300,
            autoplay: false,
        })
        expect(animation.duration).toBe(0.3)
        animation.stop()
    })
})
