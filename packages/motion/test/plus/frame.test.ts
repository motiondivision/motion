/**
 * Motion+ contract: frame loop, frameData, time, MotionGlobalConfig
 * (S50 A.9, B.10 to B.12, D). Acceptance test #40.
 */
import {
    cancelFrame,
    frame,
    frameData,
    MotionGlobalConfig,
    processFrame,
    time,
} from "motion"

let now = 1000
const runFrame = () => processFrame((now += 1000 / 60))

beforeEach(() => {
    MotionGlobalConfig.useManualTiming = true
    runFrame()
})
afterEach(() => {
    MotionGlobalConfig.useManualTiming = false
})

describe("frame", () => {
    test("§23 step order", () => {
        const order: string[] = []
        frame.postRender(() => order.push("postRender"))
        frame.render(() => order.push("render"))
        frame.preRender(() => order.push("preRender"))
        frame.update(() => order.push("update"))
        frame.read(() => order.push("read"))
        runFrame()
        expect(order).toEqual([
            "read",
            "update",
            "preRender",
            "render",
            "postRender",
        ])
    })

    test("#40 a later step scheduled from an earlier step runs in the same frame", () => {
        const w = vi.fn()
        let readAt = -1
        let writeAt = -2
        frame.read(() => {
            readAt = frameData.timestamp
            frame.render(() => {
                writeAt = frameData.timestamp
                w()
            })
        })
        runFrame()
        expect(w).toHaveBeenCalledTimes(1)
        expect(writeAt).toBe(readAt)
    })

    test("#40 the same callback scheduled twice runs once", () => {
        const f = vi.fn()
        frame.update(f)
        frame.update(f)
        runFrame()
        expect(f).toHaveBeenCalledTimes(1)
        runFrame()
        expect(f).toHaveBeenCalledTimes(1)
    })

    test("#40 keepAlive runs every frame until cancelFrame", () => {
        const f = vi.fn()
        frame.update(f, true)
        runFrame()
        runFrame()
        runFrame()
        expect(f).toHaveBeenCalledTimes(3)
        cancelFrame(f)
        runFrame()
        expect(f).toHaveBeenCalledTimes(3)
    })

    test("§26 cancelFrame removes a callback from every step", () => {
        const f = vi.fn()
        frame.read(f)
        frame.render(f)
        cancelFrame(f)
        runFrame()
        expect(f).not.toHaveBeenCalled()
    })

    test("#40 §25 immediate runs in the current frame, otherwise next frame", () => {
        const order: string[] = []
        const g = () => order.push("g:" + frameData.timestamp)
        const h = () => order.push("h:" + frameData.timestamp)
        frame.update(() => {
            frame.update(g, false, true)
            frame.update(h)
        })
        runFrame()
        const first = now
        runFrame()
        expect(order).toEqual(["g:" + first, "h:" + now])
    })

    test("callbacks receive frameData; §54 timestamp is shared within a frame", () => {
        const seen: number[] = []
        frame.read((data) => seen.push(data.timestamp))
        frame.update(() => seen.push(frameData.timestamp))
        frame.postRender(() => seen.push(time.now()))
        runFrame()
        expect(seen).toEqual([now, now, now])
        expect(frameData.timestamp).toBe(now)
    })

    test("§55 time.now() is stable within a synchronous block", () => {
        MotionGlobalConfig.useManualTiming = false
        const a = time.now()
        for (let i = 0; i < 1e5; i++) Math.sqrt(i)
        expect(time.now()).toBe(a)
    })

    test("§24/#40 render scheduled in read with useManualTiming off", async () => {
        MotionGlobalConfig.useManualTiming = false
        const result = await new Promise<[number, number]>((resolve) => {
            frame.read(() => {
                const t = frameData.timestamp
                frame.render(() => resolve([t, frameData.timestamp]))
            })
        })
        expect(result[1]).toBe(result[0])
    })
})

describe("MotionGlobalConfig", () => {
    test("§52 flags are read when an animation starts", async () => {
        const { animate, motionValue } = await import("motion")
        const v = motionValue(0)
        MotionGlobalConfig.skipAnimations = true
        try {
            animate(v, 100, { duration: 10 })
            runFrame()
            runFrame()
            expect(v.get()).toBe(100)
        } finally {
            MotionGlobalConfig.skipAnimations = false
        }
        MotionGlobalConfig.instantAnimations = true
        try {
            animate(v, 50, { duration: 10, delay: 10 })
            runFrame()
            runFrame()
            expect(v.get()).toBe(50)
        } finally {
            MotionGlobalConfig.instantAnimations = false
        }
        animate(v, 0, { duration: 10 })
        runFrame()
        runFrame()
        expect(v.get()).toBeGreaterThan(0)
    })
})
