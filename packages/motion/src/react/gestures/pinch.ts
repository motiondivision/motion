import { pinchGesture, PinchGestureOptions } from "../../gestures/pinch"
import type { VisualElement } from "../../render/VisualElement"
import { setActive } from "./utils"

/**
 * `pinch` (with its options and handlers) and `whilePinch`. Turning
 * `pinch` off ends a running pinch.
 */
export const PinchGesture = (ve: VisualElement) => {
    let stop: VoidFunction | undefined
    let pinch: any
    let options: PinchGestureOptions = {}

    /**
     * The latest `pinch` options with the handlers that drive
     * `whilePinch`, made again only when the prop changes. Once `pinch`
     * is off, the last options end the gesture.
     */
    const getOptions = () => {
        const next = ve.getProps().pinch
        if (next && next !== pinch) {
            pinch = next
            const given = typeof next === "object" ? next : {}
            options = {
                ...given,
                onStart: (event, info) => {
                    setActive(ve, "whilePinch", true)
                    given.onStart?.(event, info)
                },
                onEnd: (event, info) => {
                    setActive(ve, "whilePinch", false)
                    given.onEnd?.(event, info)
                },
            }
        }
        return options
    }

    return {
        update: () => {
            const isEnabled = !!ve.getProps().pinch
            if (isEnabled && !stop && ve.current) {
                stop = pinchGesture(ve.current as Element, ve, getOptions)
            } else if (!isEnabled && stop) {
                stop()
                stop = undefined
            }
        },
        unmount: () => stop?.(),
    }
}
