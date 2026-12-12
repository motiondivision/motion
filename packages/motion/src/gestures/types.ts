import type { ElementOrSelector } from "../utils/resolve-elements"

export type GestureTarget = ElementOrSelector | Window | Document

export interface EventOptions {
    /** Listeners are passive, default `true`. */
    passive?: boolean
    /** Each element fires its gesture only once, default `false`. */
    once?: boolean
}

export type OnHoverEndEvent = (event: PointerEvent) => void

export type OnHoverStartEvent = (
    element: Element,
    event: PointerEvent
) => void | OnHoverEndEvent

export interface PressInfo {
    success: boolean
}

export type OnPressEndEvent = (event: PointerEvent, info: PressInfo) => void

export interface PressHandlers {
    /** The press ended: same as returning a function. */
    onComplete?: OnPressEndEvent
    /** The press became active: at press down, or once `hold` is reached. */
    onActive?: () => void
    /** Each frame while held, 0 to 1 over `hold`, then over each `repeat`. */
    onHold?: (progress: number) => void
    /** Every `repeat` seconds while held, with the repeats so far. */
    onRepeat?: (count: number) => void
}

export type OnPressStartEvent = (
    element: Element,
    event: PointerEvent
) => void | OnPressEndEvent | PressHandlers

export interface PressOptions extends EventOptions {
    /** Presses needed for success, default 1. */
    count?: number
    /** Max seconds between presses of a `count` gesture, default 0.3. */
    countTimeout?: number
    /** Seconds the last press must be held, default 0. */
    hold?: number
    /** Seconds between `onRepeat` calls while held. */
    repeat?: number
    /** Stop the press from starting presses on ancestors. */
    stopPropagation?: boolean
}
