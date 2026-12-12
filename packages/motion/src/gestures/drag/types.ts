import type { InertiaOptions, Transition } from "../../animation/types"
import type { MotionValue } from "../../value/index"
import type { PanInfo, Point } from "../pan/session"

export type DragAxis = "x" | "y"

export interface DragBox {
    top?: number
    left?: number
    right?: number
    bottom?: number
}

export type DragInfo = PanInfo

export type DragHandler = (event: PointerEvent, info: DragInfo) => void

/**
 * A constraint that decides where a dragged element goes: drag sets `x`
 * and `y` to where the pointer would put the element, then calls
 * `move()`. On release, `release()` animates the element to rest and
 * resolves when it's done.
 */
export interface DragPointConstraint extends Point {
    move(): void
    release(velocity: Point, transition: InertiaOptions): Promise<unknown>
}

export interface DragConstraintsContext {
    /** The drag's options, as `motion` component props (`drag`, ...). */
    getProps(): DragProps
    /** The motion value drag moves on `axis`. */
    getAxisMotionValue(axis: DragAxis): MotionValue<any>
    /** The values when the drag started. */
    originPoint: Point
}

/**
 * Called when each drag starts, returns the constraint for that drag.
 */
export type DragConstraintsFunction = (
    context: DragConstraintsContext
) => DragPointConstraint | DragBox

export type DragConstraints =
    | false
    | DragBox
    | Element
    | { current: Element | null }
    | DragConstraintsFunction

/**
 * The options of a drag gesture, named as the `motion` component props.
 */
export interface DragProps {
    drag?: boolean | DragAxis
    dragDirectionLock?: boolean
    dragPropagation?: boolean
    dragConstraints?: DragConstraints
    dragElastic?: boolean | number | DragBox
    dragMomentum?: boolean
    dragTransition?: Transition | InertiaOptions
    dragSnapToOrigin?: boolean | DragAxis
    dragListener?: boolean
    onDragStart?: DragHandler
    onDrag?: DragHandler
    onDragEnd?: DragHandler
    onDirectionLock?(axis: DragAxis): void
    onDragTransitionEnd?(): void
    onMeasureDragConstraints?(constraints: DragBox): DragBox | void
    _dragX?: MotionValue<any> | false
    _dragY?: MotionValue<any> | false
    transformPagePoint?: (point: Point) => Point
    [key: string]: any
}

export interface DragOptions {
    /** Drag only this axis. */
    axis?: DragAxis
    /** Move these values instead of the element. */
    x?: MotionValue<number>
    y?: MotionValue<number>
    constraints?: DragConstraints
    /** Movement past the constraints, 0 to 1, default 0.35. */
    elastic?: boolean | number | DragBox
    /** Inertia after release, default true. */
    momentum?: boolean
    /** The release animation (inertia options). */
    transition?: InertiaOptions
    snapToOrigin?: boolean | DragAxis
    directionLock?: boolean
    /** Let the gesture also start drags of ancestors. */
    propagation?: boolean
    onStart?: DragHandler
    onMove?: DragHandler
    onEnd?: DragHandler
    onDirectionLock?(axis: DragAxis): void
    onTransitionEnd?(): void
    onMeasureConstraints?(constraints: DragBox): DragBox | void
}
