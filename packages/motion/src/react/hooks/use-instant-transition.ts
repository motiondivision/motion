import { useEffect, useRef, useState } from "react"
import { MotionGlobalConfig } from "../../config"
import { frame } from "../../frame/index"

/**
 * Returns `startInstantTransition(callback)`: animations started by the
 * render that `callback`'s state changes cause are instant. Animations
 * are normal again two frames after the last such render.
 */
export const useInstantTransition = (): ((callback: () => void) => void) => {
    const [renders, setRenders] = useState(0)
    const state = useRef({
        renders_: renders,
        unlockAt_: -1,
        forceRender_: undefined as VoidFunction | undefined,
    }).current
    state.renders_ = renders

    useEffect(() => {
        frame.postRender(() =>
            frame.postRender(() => {
                renders === state.unlockAt_ &&
                    (MotionGlobalConfig.instantAnimations = false)
            })
        )
    }, [renders])

    return (callback) => {
        MotionGlobalConfig.instantAnimations = true
        // The render comes in the next frame, as other Motion updates do.
        frame.postRender(
            (state.forceRender_ ||= () => setRenders((count) => count + 1))
        )
        callback()
        state.unlockAt_ = state.renders_ + 1
    }
}
