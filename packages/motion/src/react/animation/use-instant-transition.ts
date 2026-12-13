import { useCallback, useEffect, useRef, useState } from "react"
import { MotionGlobalConfig } from "../../config"
import { frame } from "../../frame"

let latestCall = 0
let isBlocking = false

/**
 * Ends instant animations two frames from now, unless called again.
 */
const unblock = (call: number) =>
    isBlocking &&
    frame.postRender(() =>
        frame.postRender(() => {
            if (isBlocking && call === latestCall) {
                isBlocking = MotionGlobalConfig.instantAnimations = false
            }
        })
    )

/**
 * Returns a function that runs a callback, with every animation it starts
 * made instant. Animations stay instant until two frames after the render
 * that follows the latest call (or after the call, if the caller is gone).
 */
export const useInstantTransition = () => {
    const [, forceRender] = useState(0)
    const isMounted = useRef(false)

    useEffect(() => {
        isMounted.current = true
        unblock(latestCall)
        return () => {
            isMounted.current = false
        }
    })

    return useCallback((callback: () => void) => {
        const call = ++latestCall
        isBlocking = MotionGlobalConfig.instantAnimations = true
        frame.postRender(() =>
            isMounted.current ? forceRender(call) : unblock(call)
        )
        callback()
    }, [])
}
