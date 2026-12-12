import { addToScope, bindToScope } from "../scope/current"
import type { FrameData } from "./types"
import { cancelFrame, frame } from "./index"
import { time } from "./time"

/**
 * Frame-locked timeout in ms: `callback(overshoot)` runs in the read step
 * of the first frame at or after `timeout`. Returns a cancel function.
 * Collected by the active scope.
 */
export const delayMs = (
    callback: (overshoot: number) => void,
    timeout: number
): VoidFunction => {
    const start = time.now()
    const run = bindToScope(callback)
    const check = ({ timestamp }: FrameData) => {
        const elapsed = timestamp - start
        if (elapsed >= timeout) {
            cancelFrame(check)
            run(elapsed - timeout)
        }
    }
    frame.read(check, true)
    return addToScope(() => cancelFrame(check))
}

/**
 * Frame-locked timeout in seconds (`motion`'s documented `delay`).
 */
export const delay = (
    callback: (overshoot: number) => void,
    seconds: number
): VoidFunction => delayMs(callback, seconds * 1000)
