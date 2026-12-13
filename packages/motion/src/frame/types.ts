export interface FrameData {
    /** Time of the current or last frame, in ms. */
    timestamp: number
    /** Time since the previous frame, in ms. */
    delta: number
    /** True while the frame's steps run. */
    isProcessing: boolean
}

export type FrameCallback = (data: FrameData) => void

export type StepName =
    | "setup"
    | "read"
    | "resolveKeyframes"
    | "preUpdate"
    | "update"
    | "preRender"
    | "render"
    | "postRender"

export type Schedule = (
    callback: FrameCallback,
    keepAlive?: boolean,
    immediate?: boolean
) => FrameCallback

/**
 * One step of a batch: call it (or its `schedule`) to schedule a callback.
 */
export interface Step extends Schedule {
    schedule: Schedule
    cancel(callback: FrameCallback): void
    process(data: FrameData): void
    /** Number of callbacks waiting for the next run. */
    size_(): number
    /** While the step runs, the id of the run (counting from 1), else 0. */
    run_?: number
}

export type Batcher = Record<StepName, Step>

export type Steps = Batcher
