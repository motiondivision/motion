import { createSteps, processSteps } from "./batcher"

const state = { timestamp: 0, delta: 0, isProcessing: false }

let queued: boolean | undefined

const flush = () => {
    queued = false
    processSteps(microtask, state) && wake()
}

const wake = () => {
    state.isProcessing || queued || ((queued = true), queueMicrotask(flush))
}

/**
 * The frame loop's step API, flushed in a microtask instead of a frame.
 */
export const microtask = /* @__PURE__ */ createSteps(wake)
