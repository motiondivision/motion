import { frame } from "../frame/index"
import { collectValues, motionValue, MotionValue } from "./index"

/**
 * A motion value computed from the motion values `transform` reads. It
 * recomputes once per frame (preRender) after any of them changes; chains
 * of derived values settle within the same frame.
 */
export const transformValue = <O>(transform: () => O): MotionValue<O> => {
    const deps = new Set<MotionValue>()
    const compute = () => {
        const found = new Set<MotionValue>()
        const latest = collectValues(found, transform)
        // Dependencies are re-tracked on every run, so conditional reads
        // are picked up.
        found.forEach((dep) => {
            if (!deps.has(dep)) {
                deps.add(dep)
                dep.on("change", schedule)
            }
        })
        return latest
    }
    let isUpdating: boolean | undefined
    const update = () => {
        isUpdating = true
        value.set(compute())
        isUpdating = false
    }
    // A change caused by this value's own listeners waits for next frame.
    const schedule = () => frame.preRender(update, false, !isUpdating)
    const value = motionValue(compute())
    return value
}
