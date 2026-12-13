/**
 * Public types of the React components.
 */
import type {
    CSSProperties,
    HTMLAttributes,
    ReactNode,
    Ref,
    RefObject,
    SVGAttributes,
} from "react"
import type {
    ResolvedValues,
    Target,
    TargetAndTransition,
    Transition,
} from "../animation/types"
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
    point: Point
    delta: Point
    offset: Point
    velocity: Point
}

export type ReorderAxis = "x" | "y" | "xy"

export type VariantLabels = string | string[]

export type Variant =
    | TargetAndTransition
    | ((
          custom: any,
          current: ResolvedValues,
          velocity: ResolvedValues
      ) => TargetAndTransition | string)

export interface Variants {
    [key: string]: Variant
}

/**
 * Anything with a `start(definition)` method, as returned by
 * `useAnimationControls()`.
 */
export interface AnimationControlsLike {
    start(definition: any, transitionOverride?: Transition): Promise<any>
    [key: string]: any
}

type MotionStyleValue = string | number | MotionValue | undefined

type TransformStyle = {
    x?: MotionStyleValue
    y?: MotionStyleValue
    z?: MotionStyleValue
    translateX?: MotionStyleValue
    translateY?: MotionStyleValue
    translateZ?: MotionStyleValue
    scale?: MotionStyleValue
    scaleX?: MotionStyleValue
    scaleY?: MotionStyleValue
    scaleZ?: MotionStyleValue
    rotate?: MotionStyleValue
    rotateX?: MotionStyleValue
    rotateY?: MotionStyleValue
    rotateZ?: MotionStyleValue
    skew?: MotionStyleValue
    skewX?: MotionStyleValue
    skewY?: MotionStyleValue
    transformPerspective?: MotionStyleValue
    originX?: MotionStyleValue
    originY?: MotionStyleValue
    originZ?: MotionStyleValue
    pathLength?: MotionStyleValue
    pathSpacing?: MotionStyleValue
    pathOffset?: MotionStyleValue
}

export type MotionStyle = {
    [K in keyof CSSProperties]?: CSSProperties[K] | MotionValue
} & TransformStyle & {
        [cssVariable: `--${string}`]: MotionStyleValue
    }

export type TransformTemplate = (
    transform: Record<string, any>,
    generatedTransform: string
) => string

export interface ViewportOptions {
    root?: RefObject<Element | null>
    once?: boolean
    margin?: string
    amount?: "some" | "all" | number
}

type EventHandler<E = PointerEvent, I = PanInfo> = (event: E, info: I) => void

/**
 * Props every `motion` component accepts on top of its element's props.
 */
export interface MotionProps {
    initial?: boolean | Target | VariantLabels
    animate?: TargetAndTransition | VariantLabels | AnimationControlsLike
    exit?: TargetAndTransition | VariantLabels
    transition?: Transition
    variants?: Variants
    custom?: any
    inherit?: boolean
    style?: MotionStyle
    transformTemplate?: TransformTemplate
    children?: ReactNode | MotionValue<number> | MotionValue<string>
    onUpdate?(latest: ResolvedValues): void
    onAnimationStart?(definition: any): void
    onAnimationComplete?(definition: any): void
    ignoreStrict?: boolean

    // Gestures
    whileHover?: TargetAndTransition | VariantLabels
    onHoverStart?(event: PointerEvent, info: { point: Point }): void
    onHoverEnd?(event: PointerEvent, info: { point: Point }): void
    whileTap?: TargetAndTransition | VariantLabels
    onTapStart?(event: PointerEvent, info: { point: Point }): void
    onTap?(event: PointerEvent, info: { point: Point }): void
    onTapCancel?(event: PointerEvent, info: { point: Point }): void
    globalTapTarget?: boolean
    whileFocus?: TargetAndTransition | VariantLabels
    whileInView?: TargetAndTransition | VariantLabels
    viewport?: ViewportOptions
    onViewportEnter?(entry: IntersectionObserverEntry | null): void
    onViewportLeave?(entry: IntersectionObserverEntry | null): void
    propagate?: { tap?: boolean }
    onPanStart?: EventHandler
    onPan?: EventHandler
    onPanEnd?: EventHandler
    onPanSessionStart?(event: PointerEvent, info: { point: Point }): void

    // Drag
    drag?: boolean | "x" | "y"
    whileDrag?: TargetAndTransition | VariantLabels
    dragConstraints?: false | Partial<BoundingBox> | RefObject<Element | null>
    dragElastic?: boolean | number | Partial<BoundingBox>
    dragMomentum?: boolean
    dragTransition?: Transition
    dragSnapToOrigin?: boolean
    dragDirectionLock?: boolean
    dragPropagation?: boolean
    dragListener?: boolean
    dragControls?: any
    onDragStart?: EventHandler
    onDrag?: EventHandler
    onDragEnd?: EventHandler
    onDirectionLock?(axis: "x" | "y"): void
    onDragTransitionEnd?(): void
    onMeasureDragConstraints?(constraints: any): any
    _dragX?: MotionValue<number> | false
    _dragY?: MotionValue<number> | false

    // Pinch
    pinch?: boolean | Record<string, any>
    whilePinch?: TargetAndTransition | VariantLabels

    // Layout
    layout?: boolean | "position" | "size" | "preserve-aspect"
    layoutId?: string
    layoutDependency?: any
    layoutScroll?: boolean
    layoutRoot?: boolean
    layoutCrossfade?: boolean
    layoutAnchor?: any
    onLayoutAnimationStart?(): void
    onLayoutAnimationComplete?(): void
    onBeforeLayoutMeasure?(box: any): void
    onLayoutMeasure?(box: any, prevBox: any): void
}

/**
 * Every HTML tag name and its element type.
 */
export interface HTMLElements extends HTMLElementTagNameMap {
    big: HTMLElement
    center: HTMLElement
    keygen: HTMLElement
    menuitem: HTMLElement
    noindex: HTMLElement
    webview: HTMLElement
}

/**
 * Element props that clash with motion props of the same name.
 */
type ClashingProps =
    | "style"
    | "children"
    | "onDrag"
    | "onDragStart"
    | "onDragEnd"
    | "onAnimationStart"
    | "onAnimationEnd"
    | "onAnimationIteration"
    | "onUpdate"

export type HTMLMotionProps<Tag extends keyof HTMLElements = "div"> = Omit<
    HTMLAttributes<HTMLElements[Tag]> & Record<string, any>,
    ClashingProps | keyof MotionProps
> &
    MotionProps & { ref?: Ref<HTMLElements[Tag]> }

export type SVGMotionProps<T extends SVGElement = SVGElement> = Omit<
    SVGAttributes<T> & Record<string, any>,
    ClashingProps | keyof MotionProps
> &
    MotionProps & {
        attrX?: number | string | MotionValue
        attrY?: number | string | MotionValue
        attrScale?: number | MotionValue
        ref?: Ref<T>
    }

export interface AnimatePresenceProps {
    children?: ReactNode
    initial?: boolean
    custom?: any
    mode?: "sync" | "wait" | "popLayout"
    onExitComplete?(): void
    propagate?: boolean
    presenceAffectsLayout?: boolean
    root?: HTMLElement | ShadowRoot
    anchorX?: "left" | "right"
    anchorY?: "top" | "bottom"
}

export interface MotionConfigProps {
    children?: ReactNode
    transition?: Transition
    reducedMotion?: "user" | "always" | "never"
    transformPagePoint?: (point: Point) => Point
    isValidProp?: (key: string) => boolean
    nonce?: string
    isStatic?: boolean
    skipAnimations?: boolean
}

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
 * @internal The layout nodes inside an `AnimatePresence`, snapshotted
 * before exiting children are removed (the layout feature registers them
 * and the function that takes the snapshots).
 */
export interface PresenceLayout {
    nodes_: Set<{ willUpdate?: VoidFunction }>
    flush_?: (safe?: boolean) => void
    /** The flush its nodes were last all queued in. */
    at_?: number
}
