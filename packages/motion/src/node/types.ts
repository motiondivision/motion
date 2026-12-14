/**
 * Types of motion components and the values and gestures they animate that
 * don't depend on React (the `motion` entry exports them too). They match
 * Motion 15's: unknown options are errors and every handler's parameters
 * are typed.
 */
import type {
    InertiaOptions,
    ResolvedValues,
    Target,
    TargetAndTransition,
    TransformProperties,
    Transition,
} from "../animation/types"
import type { DragConstraintsFunction } from "../gestures/drag/types"
import type { PinchGestureOptions } from "../gestures/pinch"
import type { PressOptions } from "../gestures/types"
import type { Box } from "../layout/node"
import type { MotionValue } from "../value"

export interface Point {
    x: number
    y: number
}

export interface BoundingBox {
    top: number
    right: number
    bottom: number
    left: number
}

export interface PanInfo {
    /** Pointer position in page coordinates. */
    point: Point
    /** Movement since the last event. */
    delta: Point
    /** Movement since the gesture started. */
    offset: Point
    /** Pointer velocity in px per second. */
    velocity: Point
}

export interface EventInfo {
    point: Point
}

export interface TapInfo {
    point: Point
}

export type ReorderAxis = "x" | "y" | "xy"

/**
 * A variant label, or labels, defined in `variants`.
 */
export type VariantLabels = string | string[]

/**
 * A variant as a function of `custom`, the current values and velocities.
 */
export type TargetResolver = (
    custom: any,
    current: ResolvedValues,
    velocity: ResolvedValues
) => TargetAndTransition | string

export type Variant = TargetAndTransition | TargetResolver

export interface Variants {
    [key: string]: Variant
}

export type AnimationDefinition =
    | VariantLabels
    | TargetAndTransition
    | TargetResolver

/**
 * Controls from `useAnimationControls()`, passed as `animate`.
 */
export interface LegacyAnimationControls {
    subscribe(visualElement: any): () => void
    start(
        definition: AnimationDefinition,
        transitionOverride?: Transition
    ): Promise<any>
    set(definition: AnimationDefinition): void
    stop(): void
    mount(): () => void
}

/** Movement past the drag constraints: true (0.5), false (0), 0 to 1 per side. */
export type DragElastic = boolean | number | Partial<BoundingBox>

export interface ResolvedConstraints {
    x: { min?: number; max?: number }
    y: { min?: number; max?: number }
}

export type TransformTemplate = (
    transform: TransformProperties,
    generatedTransform: string
) => string

export type ViewportEventHandler = (
    entry: IntersectionObserverEntry | null
) => void

export interface ViewportOptions {
    root?: { current: Element | null }
    once?: boolean
    margin?: string
    amount?: "some" | "all" | number
}

export interface PropagateOptions {
    /** Set to false to stop a tap reaching tap gestures of ancestors. */
    tap?: boolean
}

export interface MotionNodeAnimationOptions {
    /** The values (or variant) to mount with. `false` mounts at `animate`. */
    initial?: TargetAndTransition | VariantLabels | boolean
    /** The values (or variant) to animate to whenever they change. */
    animate?:
        | TargetAndTransition
        | VariantLabels
        | boolean
        | LegacyAnimationControls
    /** The values (or variant) to animate to when removed, in `AnimatePresence`. */
    exit?: TargetAndTransition | VariantLabels
    variants?: Variants
    transition?: Transition
}

export interface MotionNodeEventOptions {
    /** Every frame the values change, with the latest values. */
    onUpdate?(latest: ResolvedValues): void
    onAnimationStart?(definition: AnimationDefinition): void
    onAnimationComplete?(definition: AnimationDefinition): void
    onBeforeLayoutMeasure?(box: Box): void
    onLayoutMeasure?(box: Box, prevBox: Box): void
    onLayoutAnimationStart?(): void
    onLayoutAnimationComplete?(): void
}

export interface MotionNodePanHandlers {
    onPan?(event: PointerEvent, info: PanInfo): void
    onPanStart?(event: PointerEvent, info: PanInfo): void
    onPanSessionStart?(event: PointerEvent, info: EventInfo): void
    onPanEnd?(event: PointerEvent, info: PanInfo): void
}

export interface MotionNodeHoverHandlers {
    whileHover?: VariantLabels | TargetAndTransition
    onHoverStart?(event: PointerEvent, info: EventInfo): void
    onHoverEnd?(event: PointerEvent, info: EventInfo): void
}

export interface MotionNodeTapHandlers {
    onTap?(event: MouseEvent | TouchEvent | PointerEvent, info: TapInfo): void
    onTapStart?(
        event: MouseEvent | TouchEvent | PointerEvent,
        info: TapInfo
    ): void
    onTapCancel?(
        event: MouseEvent | TouchEvent | PointerEvent,
        info: TapInfo
    ): void
    whileTap?: VariantLabels | TargetAndTransition
    /** Taps that start on this element can end anywhere. */
    globalTapTarget?: boolean
    /** Options of the press gesture. */
    tap?: PressOptions
}

export interface TapHandlers extends MotionNodeTapHandlers {}

export interface MotionNodeFocusHandlers {
    whileFocus?: VariantLabels | TargetAndTransition
}

export interface MotionNodeViewportOptions {
    whileInView?: VariantLabels | TargetAndTransition
    onViewportEnter?: ViewportEventHandler
    onViewportLeave?: ViewportEventHandler
    viewport?: ViewportOptions
}

export interface MotionNodeDraggableOptions {
    drag?: boolean | "x" | "y"
    whileDrag?: VariantLabels | TargetAndTransition
    dragDirectionLock?: boolean
    dragPropagation?: boolean
    dragConstraints?:
        | false
        | Partial<BoundingBox>
        | Element
        | { current: Element | null }
        | DragConstraintsFunction
    dragElastic?: DragElastic
    dragMomentum?: boolean
    dragTransition?: InertiaOptions
    /** Controls from `useDragControls()`. */
    dragControls?: any
    dragSnapToOrigin?: boolean | "x" | "y"
    dragListener?: boolean
    onMeasureDragConstraints?: (constraints: BoundingBox) => BoundingBox | void
    _dragX?: MotionValue<number>
    _dragY?: MotionValue<number>
}

export interface MotionNodeDragHandlers {
    onDragStart?(
        event: MouseEvent | TouchEvent | PointerEvent,
        info: PanInfo
    ): void
    onDragEnd?(
        event: MouseEvent | TouchEvent | PointerEvent,
        info: PanInfo
    ): void
    onDrag?(event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo): void
    onDirectionLock?(axis: "x" | "y"): void
    onDragTransitionEnd?(): void
}

export interface DraggableProps
    extends MotionNodeDragHandlers,
        MotionNodeDraggableOptions {}

export interface MotionNodeLayoutOptions {
    layout?: boolean | "position" | "size" | "preserve-aspect" | "x" | "y"
    layoutId?: string
    onLayoutAnimationStart?(): void
    onLayoutAnimationComplete?(): void
    layoutDependency?: any
    layoutScroll?: boolean
    layoutRoot?: boolean
    /** The point (fractions of the element's size) layout animates around. */
    layoutAnchor?: { x: number; y: number } | false
    "data-framer-portal-id"?: string
    layoutCrossfade?: boolean
}

export interface MotionNodeAdvancedOptions {
    /** Passed to variant functions. */
    custom?: any
    /** Set to false to stop inheriting variant changes from the parent. */
    inherit?: boolean
    ignoreStrict?: boolean
    values?: { [key: string]: MotionValue<number> | MotionValue<string> }
    transformTemplate?: TransformTemplate
    fx?: boolean
    "data-framer-appear-id"?: string
}

export type PinchProps = PinchGestureOptions

export interface MotionNodeOptions
    extends MotionNodeAnimationOptions,
        MotionNodeEventOptions,
        MotionNodePanHandlers,
        MotionNodeTapHandlers,
        MotionNodeHoverHandlers,
        MotionNodeFocusHandlers,
        MotionNodeViewportOptions,
        MotionNodeDragHandlers,
        MotionNodeDraggableOptions,
        MotionNodeLayoutOptions,
        MotionNodeAdvancedOptions {
    propagate?: PropagateOptions
    pinch?: boolean | PinchProps
    whilePinch?: VariantLabels | TargetAndTransition
}

export type ReducedMotionConfig = "always" | "never" | "user"

export interface PresenceContextProps {
    id: string
    isPresent: boolean
    /** With `element`, the registered motion element (for `popLayout`). */
    register(id: string | number, element?: () => Element | null): () => void
    onExitComplete?(id: string | number): void
    initial?: false | Target | VariantLabels
    custom?: any
    keepValuesOnRemount?: boolean
    /** @internal The layout nodes of its `AnimatePresence`. */
    layout_?: PresenceLayout
}

/**
 * The layout nodes inside an `AnimatePresence`, snapshotted
 * before exiting children are removed (the layout feature registers them
 * and the function that takes the snapshots).
 */
export interface PresenceLayout {
    nodes_: Set<{ willUpdate?: VoidFunction }>
    flush_?: (safe?: boolean) => void
    /** The flush its nodes were last all queued in. */
    at_?: number
}
