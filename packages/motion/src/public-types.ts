/**
 * Public type names (as Motion 15 exports them) for types the rest of the
 * source declares under other names or inline. Types only: no runtime code,
 * and no React types (the `motion` entry exports these).
 */
import type { AnimateViewOptions } from "./view/index"
import type { FrameCallback, StepName } from "./frame/types"
import type { PinchHandler, PinchLimits, PinchStart } from "./gestures/pinch"
import type { PressInfo } from "./gestures/types"
import type { Point } from "./gestures/pan/session"
import type { MotionScopeState } from "./scope/types"

export type Subscriber<T> = (v: T) => void

export type PressGestureInfo = PressInfo

export type OnPinchEvent = PinchHandler

export type OnPinchStartEvent = PinchStart

export interface PinchHandlers {
    onPinch?: PinchHandler
    onComplete?: PinchHandler
}

export interface PinchRotateOptions extends PinchLimits {
    /** On release, rotate to the nearest multiple of this many degrees. */
    snap?: number
}

export type TransformInputRange = number[]
export type MapInputRange = number[]
export type SingleTransformer<I, O> = (input: I) => O
export type MultiTransformer<I, O> = (input: I[]) => O
export type ValueTransformer<I, O> =
    | SingleTransformer<I, O>
    | MultiTransformer<I, O>

export type DelayedFunction = (overshoot: number) => void

/** The jump of `steps()`: "end" (jump-end) or "start" (jump-start). */
export type Direction = "start" | "end"

export type TransformPoint = (point: Point) => Point

export type MediaConditions = string | Record<string, string>

export type ScopeState = MotionScopeState

export type StepId = StepName
export type Process = FrameCallback
export type CancelProcess = (process: Process) => void

export type ViewTransitionOptions = AnimateViewOptions
