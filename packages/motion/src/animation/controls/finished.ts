/**
 * The `finished` mechanics shared by playback controls: a promise created
 * on demand, resolved when a run ends, and replaced when a new run starts,
 * so callbacks of an earlier run never fire again.
 */
export interface Finishable {
    finished_?: Promise<void>
    resolve_?: VoidFunction
    settled_?: boolean
}

export const getFinished = (controls: Finishable): Promise<void> =>
    controls.finished_ ||
    (controls.finished_ = new Promise<void>((r) => (controls.resolve_ = r)))

/**
 * Ends the run: `finished` resolves (also when nothing awaited it yet).
 */
export const settle = (controls: Finishable) => {
    getFinished(controls)
    controls.resolve_!()
    controls.settled_ = true
}

/**
 * Starts a new run: the next `finished` read waits for it.
 */
export const renew = (controls: Finishable) => {
    if (controls.settled_) controls.finished_ = controls.settled_ = undefined
}
