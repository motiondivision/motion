import { cancelFrame, frame } from "../../frame/index"
import { motionValue, type MotionValue } from "../../value/index"
import { useConstant } from "../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

/**
 * A motion value that follows the velocity (per second) of `value`. It
 * updates once per frame while that velocity isn't 0, so it settles at 0
 * once `value` stops changing.
 */
export const useVelocity = (
    value: MotionValue<number>
): MotionValue<number> => {
    const state = useConstant(() => {
        const update = () => {
            const latest = state.source_.getVelocity()
            state.velocity_.set(latest)
            latest && frame.update(update)
        }
        return {
            source_: value,
            velocity_: motionValue(value.getVelocity()),
            update_: update,
        }
    })
    state.source_ = value

    useIsomorphicLayoutEffect(() => {
        const { update_: update } = state
        const unsubscribe = value.on("change", () =>
            frame.update(update, false, true)
        )
        return () => {
            unsubscribe()
            cancelFrame(update)
        }
    }, [value])

    return state.velocity_
}
