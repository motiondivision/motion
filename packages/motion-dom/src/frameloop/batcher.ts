import { MotionGlobalConfig } from "motion-utils"
import { stepsOrder } from "./order"
import { createRenderStep } from "./render-step"
import { Batcher, FrameData, Process, StepId, Steps } from "./types"

const maxElapsed = 40

export function createRenderBatcher(
    scheduleNextBatch: (callback: Function) => void,
    allowKeepAlive: boolean,
    state: FrameData = {
        delta: 0.0,
        timestamp: 0.0,
        isProcessing: false,
    }
) {
    let runNextFrame = false
    let useDefaultElapsed = true

    const flagRunNextFrame = () => (runNextFrame = true)

    const steps = {} as Steps
    const schedule = {} as Batcher

    for (const key of stepsOrder) {
        const step = (steps[key] = createRenderStep(flagRunNextFrame))

        schedule[key] = (process, keepAlive, immediate) => {
            if (!runNextFrame) wake()

            return step.schedule(process, keepAlive, immediate)
        }
    }

    const processBatch = () => {
        const useManualTiming = MotionGlobalConfig.useManualTiming
        const timestamp = useManualTiming
            ? state.timestamp
            : performance.now()
        runNextFrame = false

        if (!useManualTiming) {
            state.delta = useDefaultElapsed
                ? 1000 / 60
                : Math.max(Math.min(timestamp - state.timestamp, maxElapsed), 1)
        }

        state.timestamp = timestamp
        state.isProcessing = true

        // steps' keys are in stepsOrder
        for (const key in steps) steps[key as StepId].process(state)

        state.isProcessing = false

        if (runNextFrame && allowKeepAlive) {
            useDefaultElapsed = false
            scheduleNextBatch(processBatch)
        }
    }

    const wake = () => {
        runNextFrame = true
        useDefaultElapsed = true

        if (!state.isProcessing) {
            scheduleNextBatch(processBatch)
        }
    }

    const cancel = (process: Process) => {
        for (const key in steps) steps[key as StepId].cancel(process)
    }

    return { schedule, cancel, state, steps }
}
