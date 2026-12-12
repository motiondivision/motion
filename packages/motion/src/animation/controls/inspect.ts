import { frameData } from "../../frame/data"
import { time } from "../../frame/time"

/**
 * Development builds report each animation start to an inspector
 * installed as `globalThis.__MOTION_INSPECT__`. A missing or failing
 * inspector never affects the animation.
 */
export const reportStart = (animation: object, options: object) => {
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
