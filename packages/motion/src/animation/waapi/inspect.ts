import { frameData } from "../../frame/data"
import { time } from "../../frame/time"

/**
 * Development only: tells an inspector (`globalThis.__MOTION_INSPECT__`)
 * that an animation started. A missing or throwing inspector is ignored.
 */
export const inspectAnimation = (animation: object, options: object) => {
    if (process.env.NODE_ENV !== "production") {
        try {
            ;(globalThis as any).__MOTION_INSPECT__?.({
                kind: "animation-start",
                animation,
                options,
                timestamp: time.now(),
                frameTimestamp: frameData.timestamp,
                frameIsProcessing: frameData.isProcessing,
            })
        } catch (e) {}
    }
}
