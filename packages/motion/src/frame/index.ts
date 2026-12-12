import { MotionGlobalConfig } from "../config"
import { clamp } from "../utils/clamp"
import { createSteps, processSteps, stepNames } from "./batcher"
import { clock, frameData } from "./data"
import type { FrameCallback } from "./types"

export { frameData }

let requested: unknown

/**
 * True when the loop went idle: its next frame's delta is one 60 Hz frame.
 */
let idle: unknown = true

const wake = () => {
    // requestAnimationFrame is looked up at each wake, never at import
    // (SSR, fake timers installed after import).
    frameData.isProcessing ||
        (requested ||= globalThis.requestAnimationFrame?.(onFrame))
}

/**
 * Schedules callbacks on one step of the next frame:
 * `frame.render(callback, keepAlive?, immediate?)`.
 */
export const frame = /* @__PURE__ */ createSteps(wake)

/**
 * The frame's steps in order, each with `schedule`, `cancel`, `process`.
 */
export const frameSteps = frame

/**
 * Removes a callback from every step, keep-alive included.
 */
export const cancelFrame = (callback: FrameCallback) =>
    stepNames.forEach((name) => frame[name].cancel(callback))

/**
 * Runs one whole frame now, at `timestamp` (default: the current time, or
 * the last frame's under manual timing). Ignored while a frame runs.
 * `fromLoop` is internal.
 */
export const processFrame = (timestamp?: number, fromLoop?: boolean) => {
    if (frameData.isProcessing) return
    timestamp ??= MotionGlobalConfig.useManualTiming
        ? frameData.timestamp
        : performance.now()
    // Capped, so a frame after a long gap (idle loop, background tab)
    // doesn't make physics jump.
    frameData.delta =
        fromLoop && idle
            ? 1000 / 60
            : clamp(1, 40, timestamp - frameData.timestamp)
    frameData.timestamp = timestamp
    clock.now_ = undefined
    idle = !processSteps(frame, frameData)
    idle || wake()
}

const onFrame = () => {
    requested = 0
    processFrame(undefined, true)
}
