// Ported from packages/motion-dom/src/frameloop/__tests__/throwing-callback.test.ts
import { frame as publicFrame, frameData, processFrame } from "motion"

describe("processFrame with a frame callback that throws", () => {
    test("isn't left processing, so the next frame runs", async () => {
        const frame = publicFrame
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
