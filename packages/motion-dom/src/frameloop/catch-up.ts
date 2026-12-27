import { frameData } from "./frame-data"
import { frameSteps } from "./frame"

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
    const pre = (preRender.caught = new Set())
    const post = (render.caught = new Set())
    try {
        change()
        /**
         * A Set's iteration includes what's added while it runs: work
         * that schedules more work.
         */
        for (const callback of pre) callback(frameData)
        preRender.caught = undefined
        for (const callback of post) callback(frameData)
    } finally {
        preRender.caught = render.caught = undefined
    }
}
