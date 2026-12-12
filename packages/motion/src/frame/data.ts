import type { FrameData } from "./types"

/**
 * The live data of the current (or last) frame, shared by every callback.
 */
export const frameData: FrameData = {
    timestamp: 0,
    delta: 0,
    isProcessing: false,
}

/**
 * `time.now()`'s cached value. The frame loop clears it as each frame
 * starts, so reads during the frame report the frame's timestamp.
 */
export const clock: { now_?: number } = {}
