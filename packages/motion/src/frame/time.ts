import { MotionGlobalConfig } from "../config"
import { clock, frameData } from "./data"

const clear = () => {
    clock.now_ = undefined
}

/**
 * Frame-synced clock, in ms. During a frame (or with manual timing) it
 * reports the frame's timestamp. Outside a frame it reads
 * `performance.now()`. Either way the value holds until the end of the
 * current task, so every read in one synchronous block agrees.
 */
export const time = {
    now: (): number => {
        if (clock.now_ === undefined) {
            time.set(
                frameData.isProcessing || MotionGlobalConfig.useManualTiming
                    ? frameData.timestamp
                    : performance.now()
            )
        }
        return clock.now_!
    },
    set: (newTime: number): void => {
        clock.now_ = newTime
        queueMicrotask(clear)
    },
}
