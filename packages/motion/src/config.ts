export interface MotionGlobalConfigType {
    /** Complete every new animation at once. */
    skipAnimations: boolean
    /** Run every new animation with zero duration and delay. */
    instantAnimations: boolean
    /** Frame timestamps come only from processFrame(). */
    useManualTiming: boolean
    /** Add will-change automatically for animating values. */
    WillChange?: unknown
    /** Override the default mixer. */
    mix?: <T>(a: T, b: T) => (p: number) => T
}

export const MotionGlobalConfig: MotionGlobalConfigType = {
    skipAnimations: false,
    instantAnimations: false,
    useManualTiming: false,
}
