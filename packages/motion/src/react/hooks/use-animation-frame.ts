import { useContext, useEffect, useRef } from "react"
import { cancelFrame, frame } from "../../frame/index"
import type { FrameData } from "../../frame/types"
import { MotionConfigContext } from "../context/MotionConfigContext"

export type FrameCallback = (time: number, delta: number) => void

/**
 * Calls the latest `callback` once per animation frame (in the frame
 * loop's update step) while the component is mounted, with the ms since
 * its first call and since the last frame. `undefined` pauses it.
 */
export const useAnimationFrame = (callback?: FrameCallback) => {
    const latest = useRef<FrameCallback | undefined>(callback)
    const start = useRef<number | undefined>(undefined)
    const { isStatic } = useContext(MotionConfigContext)
    latest.current = callback
    const isActive = !!callback && !isStatic

    useEffect(() => {
        if (!isActive) return
        const tick = ({ timestamp, delta }: FrameData) => {
            start.current ??= timestamp
            latest.current?.(timestamp - start.current, delta)
        }
        frame.update(tick, true)
        return () => cancelFrame(tick)
    }, [isActive])
}
