import { frameData } from "./frame-data"
import { frameSteps } from "./frame"
import type { Process, Step } from "./types"

const report = (error: unknown) =>
    queueMicrotask(() => {
        throw error
    })

/**
 * Take the one-off work scheduled on `step` until the returned function
 * runs it, and puts the step back.
 *
 * Work that already ran here runs again only if it's scheduled with
 * `immediate`, as within a step. Persistent callbacks keep their
 * once-a-frame rhythm.
 */
function hold(step: Step) {
    const { take, cancel } = step
    const queue = new Set<Process>()
    const ran = new Set<Process>()
    let running: Process | undefined

    step.take = (process, keepAlive, immediate) => {
        if (keepAlive || (ran.has(process) && (!immediate || process === running))) {
            return false
        }
        ran.delete(process)
        queue.delete(process)
        queue.add(process)
        return true
    }
    step.cancel = (process) => {
        queue.delete(process)
        cancel(process)
    }

    return () => {
        /**
         * A Set's iteration includes what's added while it runs: work
         * that schedules more work. One that throws doesn't stop the
         * others; the error is reported in a microtask, as in a frame.
         */
        for (const process of queue) {
            queue.delete(process)
            ran.add(process)
            running = process
            try {
                process(frameData)
            } catch (error) {
                report(error)
            }
        }
        step.take = take
        step.cancel = cancel
    }
}

/**
 * Run `change`, then the preRender and render work it schedules, now,
 * so what depends on it is written before the next paint. For changes
 * found after the frame's own writes, like a measurement.
 *
 * Only work scheduled during the catch up runs. Other scheduled and
 * persistent callbacks stay where they are, and run once next frame.
 */
export function catchUp(change: VoidFunction) {
    const pre = hold(frameSteps.preRender)
    const post = hold(frameSteps.render)
    try {
        change()
    } catch (error) {
        report(error)
    }
    pre()
    post()
}
