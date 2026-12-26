import { createRenderBatcher } from "../batcher"

/**
 * #4134: A frame callback that throws must not stop the frameloop. Like
 * requestAnimationFrame, the error is reported and every other callback,
 * this frame and later ones, still runs.
 */
describe("a frame callback that throws", () => {
    let queue: Function[]
    let errors: unknown[]
    let queueMicrotask: typeof globalThis.queueMicrotask

    /**
     * Like requestAnimationFrame, an error thrown out of a frame doesn't
     * stop the next one from being called.
     */
    const tick = () =>
        queue.splice(0).forEach((callback) => {
            try {
                callback()
            } catch {}
        })

    const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve))

    beforeEach(() => {
        queue = []
        errors = []
        queueMicrotask = globalThis.queueMicrotask
        /**
         * The error is rethrown in a microtask so the browser reports it.
         * Catch it here so it doesn't fail the test run.
         */
        globalThis.queueMicrotask = (callback) =>
            queueMicrotask(() => {
                try {
                    callback()
                } catch (error) {
                    errors.push(error)
                }
            })
    })

    afterEach(() => {
        globalThis.queueMicrotask = queueMicrotask
    })

    const createFrame = () =>
        createRenderBatcher((callback) => queue.push(callback), true).schedule

    test("still runs the other callbacks in the same frame", () => {
        const frame = createFrame()
        const order: string[] = []

        frame.read(() => order.push("read before"))
        frame.read(() => {
            throw new Error("boom")
        })
        frame.read(() => order.push("read after"))
        frame.render(() => order.push("render"))

        tick()

        expect(order).toEqual(["read before", "read after", "render"])
    })

    test("still runs callbacks in later frames", () => {
        const frame = createFrame()

        frame.read(() => {
            throw new Error("boom")
        })
        tick()

        let hasRun = false
        frame.read(() => (hasRun = true))

        expect(queue.length).toBe(1)
        tick()
        expect(hasRun).toBe(true)
    })

    test("keeps keepAlive callbacks running", () => {
        const frame = createFrame()
        let count = 0

        frame.update(() => count++, true)
        frame.read(() => {
            throw new Error("boom")
        })

        tick()
        tick()
        tick()

        expect(count).toBe(3)
    })

    test("reports the error", async () => {
        const frame = createFrame()
        const error = new Error("boom")

        frame.render(() => {
            throw error
        })
        tick()
        await flushMicrotasks()

        expect(errors).toEqual([error])
    })
})

describe("processFrame with a frame callback that throws", () => {
    test("isn't left processing, so the next frame runs", async () => {
        const { frame, frameData } = require("../index")
        const { processFrame } = require("../process-frame")
        const errors: unknown[] = []
        const { queueMicrotask } = globalThis
        globalThis.queueMicrotask = (callback) =>
            queueMicrotask(() => {
                try {
                    callback()
                } catch (error) {
                    errors.push(error)
                }
            })

        frame.update(() => {
            throw new Error("boom")
        })
        processFrame()
        expect(frameData.isProcessing).toBe(false)

        let hasRun = false
        frame.update(() => (hasRun = true))
        processFrame()
        expect(hasRun).toBe(true)

        await new Promise((resolve) => setTimeout(resolve))
        globalThis.queueMicrotask = queueMicrotask
        expect(errors).toHaveLength(1)
    })
})
