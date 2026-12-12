import { frameData, MotionGlobalConfig, processFrame } from "motion"

/**
 * Advance the manual clock by `ms`, one 60 fps frame at a time, letting
 * promises settle between frames (as the Motion+ FX tests do).
 */
export const step = async (ms: number) => {
    MotionGlobalConfig.useManualTiming = true
    const end = frameData.timestamp + ms
    let t = frameData.timestamp
    while (t < end) {
        t = Math.min(t + 1000 / 60, end)
        processFrame(t)
        await Promise.resolve()
    }
}

export const manualTiming = () => {
    beforeEach(() => {
        MotionGlobalConfig.useManualTiming = true
    })
    afterEach(() => {
        MotionGlobalConfig.useManualTiming = false
    })
}
