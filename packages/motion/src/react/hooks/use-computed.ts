import { cancelFrame, frame } from "../../frame/index"
import { collectValues, motionValue, type MotionValue } from "../../value/index"
import { useConstant } from "../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

/**
 * A motion value computed by `compute` from the motion values it reads
 * with `get()`. The latest `compute` runs on every render, and when one of
 * those values changes: at once (`sync`) or once in the next frame,
 * before render. It listens to them only while the component is mounted,
 * and catches up with changes made before it started listening.
 */
export const useComputed = <O>(
    compute: () => O,
    sync?: boolean
): MotionValue<O> => {
    const state = useConstant(() => {
        const found = new Set<MotionValue>()
        const deps = new Map<MotionValue, VoidFunction>()
        let isMounted: boolean | undefined

        const evaluate = () => {
            found.clear()
            return collectValues(found, state.compute_)
        }

        const track = () => {
            if (!isMounted) return
            deps.forEach(
                (stop, dep) => found.has(dep) || (stop(), deps.delete(dep))
            )
            found.forEach(
                (dep) =>
                    deps.has(dep) || deps.set(dep, dep.on("change", listener))
            )
        }

        const update = () => {
            state.value_.set(evaluate())
            track()
        }

        const listener = sync
            ? update
            : () => frame.preRender(update, false, true)

        return {
            compute_: compute,
            value_: undefined as unknown as MotionValue<O>,
            evaluate_: evaluate,
            track_: track,
            mount_: () => {
                isMounted = true
                update()
                return () => {
                    isMounted = false
                    cancelFrame(update)
                    deps.forEach((stop) => stop())
                    deps.clear()
                }
            },
        }
    })

    state.compute_ = compute
    const value = state.value_
    if (value) {
        value.set(state.evaluate_())
    } else {
        state.value_ = motionValue(state.evaluate_())
    }

    useIsomorphicLayoutEffect(state.mount_, [])
    useIsomorphicLayoutEffect(state.track_)

    return state.value_
}
