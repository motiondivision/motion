import { bindToScope } from "../scope/current"
import type { EventOptions, GestureTarget, OnHoverStartEvent } from "./types"
import { setupGesture } from "./utils/setup"

/**
 * Touch input emulates hover events, which never start or end a hover.
 */
const isTouch = (event: PointerEvent) => event.pointerType === "touch"

/**
 * Calls `onHoverStart(element, event)` when a pointer that can hover enters
 * an element. A returned function is called with the event that ends it.
 */
export const hover = (
    target: GestureTarget,
    onHoverStart: OnHoverStartEvent,
    options: EventOptions = {}
): VoidFunction => {
    const [targets, eventOptions, cancel] = setupGesture(target, options)
    const start = bindToScope(onHoverStart)

    targets.forEach((element: any) => {
        let done: boolean | undefined
        let active: boolean | undefined

        element.addEventListener(
            "pointerenter",
            (startEvent: PointerEvent) => {
                if (done || active || isTouch(startEvent)) return
                done = options.once
                const onEnd = start(element, startEvent)
                if (typeof onEnd !== "function") return
                active = true
                const onLeave = (endEvent: PointerEvent) => {
                    if (isTouch(endEvent)) return
                    active = false
                    element.removeEventListener("pointerleave", onLeave)
                    onEnd(endEvent)
                }
                element.addEventListener("pointerleave", onLeave, eventOptions)
            },
            eventOptions
        )
    })

    return cancel
}
