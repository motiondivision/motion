import { frameData } from "./frame-data"
import { frameSteps } from "./frame"
import type { Caught } from "./types"

function drain(caught: Caught) {
    /**
     * A Set's iteration includes what's added while it runs: work that
     * schedules more work. One that throws doesn't stop the others; the
     * error is reported in a microtask, as in a frame.
     */
    for (const callback of caught.queue) {
        caught.queue.delete(callback)
        caught.ran.add(callback)
        caught.running = callback
        try {
            callback(frameData)
        } catch (error) {
            queueMicrotask(() => {
                throw error
            })
        }
    }
    caught.running = undefined
}

const create = (): Caught => ({ queue: new Set(), ran: new Set() })

/**
 * Run `change`, then the preRender and render work it schedules, now,
 * so what depends on it is written before the next paint. For changes
 * found after the frame's own writes, like a measurement.
 *
 * Only work scheduled during the catch up runs. Other scheduled and
 * persistent callbacks stay where they are, and run once next frame.
 */
export function catchUp(change: VoidFunction) {
    const { preRender, render } = frameSteps
    const outer = [preRender.caught, render.caught]
    const pre = (preRender.caught = create())
    const post = (render.caught = create())
    try {
        change()
    } catch (error) {
        queueMicrotask(() => {
            throw error
        })
    }
    drain(pre)
    preRender.caught = outer[0]
    drain(post)
    render.caught = outer[1]
}
