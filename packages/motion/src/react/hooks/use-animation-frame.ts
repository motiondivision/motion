import { useEffect, useRef } from "react"
import { cancelFrame, frame } from "../../frame/index"
import type { FrameData } from "../../frame/types"

export type FrameCallback = (time: number, delta: number) => void

/**
 * Calls the latest `callback` once per animation frame (in the frame
 * loop's update step) while the component is mounted, with the ms since
 * its first call and since the last frame. `undefined` pauses it.
 */
export const useAnimationFrame = (callback?: FrameCallback) => {
    const state = useRef<{ callback_?: FrameCallback; start_?: number }>(
        {}
    ).current
    state.callback_ = callback
    const isActive = !!callback

    useEffect(() => {
        if (!isActive) return
        const tick = ({ timestamp, delta }: FrameData) => {
            state.start_ ?? (state.start_ = timestamp)
            state.callback_?.(timestamp - state.start_, delta)
        }
        frame.update(tick, true)
        return () => cancelFrame(tick)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isActive])
}
