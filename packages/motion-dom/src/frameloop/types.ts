export type Process = (data: FrameData) => void

export type Schedule = (
    process: Process,
    keepAlive?: boolean,
    immediate?: boolean
) => Process

/**
 * Work caught up by `catchUp()`: queued, already run, and running.
 */
export interface Caught {
    queue: Set<Process>
    ran: Set<Process>
    running?: Process
}

export interface Step {
    schedule: Schedule
    cancel: (process: Process) => void
    process: (data: FrameData) => void
    caught?: Caught
}

export type StepId =
    | "setup"
    | "read"
    | "resolveKeyframes"
    | "preUpdate"
    | "update"
    | "preRender"
    | "render"
    | "postRender"

export type CancelProcess = (process: Process) => void

export type Batcher = {
    [key in StepId]: Schedule
}

export type Steps = {
    [key in StepId]: Step
}

export interface FrameData {
    delta: number
    timestamp: number
    isProcessing: boolean
}
