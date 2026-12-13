import type { Batcher, FrameCallback, FrameData, Step, StepName } from "./types"

export const stepNames: StepName[] = [
    "setup",
    "read",
    "resolveKeyframes",
    "preUpdate",
    "update",
    "preRender",
    "render",
    "postRender",
]

const createStep = (wake: VoidFunction): Step => {
    /**
     * Callbacks for the run in progress and for the next run. They swap on
     * every run, so steady-state frames allocate nothing.
     */
    let thisFrame = new Set<FrameCallback>()
    let nextFrame = new Set<FrameCallback>()
    const keepAlive = new WeakSet<FrameCallback>()
    let isProcessing: boolean | undefined
    let runs = 0
    let running: FrameCallback | undefined
    let latest: FrameData

    const run = (callback: FrameCallback) => {
        keepAlive.has(callback) && nextFrame.add(callback)
        running = callback
        try {
            callback(latest)
        } catch (error) {
            // Report without breaking the rest of the frame.
            queueMicrotask(() => {
                throw error
            })
        }
        running = undefined
    }

    const step = ((callback, keep, immediate) => {
        keep && keepAlive.add(callback)
        if (immediate && isProcessing) {
            // Run it later in this step, once, even if it already ran.
            // A callback asking for itself while it runs is served.
            if (callback !== running) {
                thisFrame.delete(callback)
                thisFrame.add(callback)
            }
        } else {
            nextFrame.add(callback)
            wake()
        }
        return callback
    }) as Step

    step.schedule = step
    step.cancel = (callback) => {
        nextFrame.delete(callback)
        thisFrame.delete(callback)
        keepAlive.delete(callback)
    }
    step.process = (data) => {
        // A flush requested while this step runs is already served.
        if (isProcessing) return
        latest = data
        isProcessing = true
        step.run_ = ++runs
        const queue = thisFrame
        thisFrame = nextFrame
        nextFrame = queue
        thisFrame.forEach(run)
        thisFrame.clear()
        step.run_ = 0
        isProcessing = false
    }
    step.size_ = () => nextFrame.size

    return step
}

/**
 * The steps of one batcher (the frame loop or the microtask queue).
 * `wake` is called whenever a callback waits for the next batch.
 */
export const createSteps = (wake: VoidFunction): Batcher => {
    const steps = {} as Batcher
    stepNames.forEach((name) => (steps[name] = createStep(wake)))
    return steps
}

/**
 * Runs every step in order. Returns true when callbacks wait for the next
 * batch.
 */
export const processSteps = (steps: Batcher, state: FrameData) => {
    state.isProcessing = true
    stepNames.forEach((name) => steps[name].process(state))
    state.isProcessing = false
    return stepNames.some((name) => steps[name].size_())
}
