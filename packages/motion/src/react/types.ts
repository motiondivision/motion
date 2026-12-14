/**
 * Public types of the React components. They match Motion 15's: unknown
 * props are errors and every handler's parameters are typed.
 */
import type {
    CSSProperties,
    JSX,
    PropsWithoutRef,
    ReactNode,
    RefAttributes,
    SVGAttributes,
} from "react"
import type {
    AnyResolvedKeyframe,
    InertiaOptions,
    ResolvedValues,
    SVGPathProperties,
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

export type { ResolvedValues, TargetAndTransition }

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
    onMeasureDragConstraints?: (
        constraints: BoundingBox
    ) => BoundingBox | void
    _dragX?: MotionValue<number>
    _dragY?: MotionValue<number>
}

export interface MotionNodeDragHandlers {
    onDragStart?(
        event: MouseEvent | TouchEvent | PointerEvent,
        info: PanInfo
    ): void
    onDragEnd?(event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo): void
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

export type MotionValueString = MotionValue<string>
export type MotionValueNumber = MotionValue<number>
export type MotionValueAny = MotionValue<any>
export type AnyMotionValue = MotionValueNumber | MotionValueString | MotionValueAny

export type MakeMotion<T> = { [K in keyof T]: T[K] | AnyMotionValue }

export type MotionCSS = MakeMotion<
    Omit<
        CSSProperties,
        "rotate" | "scale" | "perspective" | "x" | "y" | "z" | "pathLength"
    >
>

export type MotionTransform = MakeMotion<TransformProperties>

/**
 * csstype 3.2.4+ adds a CSS `pathLength` property to React's CSSProperties.
 * Motion's `pathLength` is the numeric SVG one, but it accepts the CSS type
 * too, so a React.CSSProperties object can be passed as `style`.
 */
type CSSPathLength = CSSProperties extends { pathLength?: infer T } ? T : never

type MotionSVGProps = MakeMotion<
    Omit<SVGPathProperties, "pathLength"> & {
        pathLength?: SVGPathProperties["pathLength"] | CSSPathLength
    }
>

/**
 * The `style` prop: CSS, individual transforms and SVG path values, each
 * a value or a motion value.
 */
export interface MotionStyle extends MotionCSS, MotionTransform, MotionSVGProps {}

export interface MotionCSSVariables {
    [key: `--${string}`]: MotionValueNumber | MotionValueString | AnyResolvedKeyframe
}

/**
 * Props every `motion` component accepts on top of its element's props.
 */
export interface MotionProps extends MotionNodeOptions {
    style?: MotionStyle
    children?: ReactNode | MotionValueNumber | MotionValueString
}

/**
 * Every HTML tag name and its element type.
 */
export interface HTMLElements {
    a: HTMLAnchorElement
    abbr: HTMLElement
    address: HTMLElement
    area: HTMLAreaElement
    article: HTMLElement
    aside: HTMLElement
    audio: HTMLAudioElement
    b: HTMLElement
    base: HTMLBaseElement
    bdi: HTMLElement
    bdo: HTMLElement
    big: HTMLElement
    blockquote: HTMLQuoteElement
    body: HTMLBodyElement
    br: HTMLBRElement
    button: HTMLButtonElement
    canvas: HTMLCanvasElement
    caption: HTMLElement
    center: HTMLElement
    cite: HTMLElement
    code: HTMLElement
    col: HTMLTableColElement
    colgroup: HTMLTableColElement
    data: HTMLDataElement
    datalist: HTMLDataListElement
    dd: HTMLElement
    del: HTMLModElement
    details: HTMLDetailsElement
    dfn: HTMLElement
    dialog: HTMLDialogElement
    div: HTMLDivElement
    dl: HTMLDListElement
    dt: HTMLElement
    em: HTMLElement
    embed: HTMLEmbedElement
    fieldset: HTMLFieldSetElement
    figcaption: HTMLElement
    figure: HTMLElement
    footer: HTMLElement
    form: HTMLFormElement
    h1: HTMLHeadingElement
    h2: HTMLHeadingElement
    h3: HTMLHeadingElement
    h4: HTMLHeadingElement
    h5: HTMLHeadingElement
    h6: HTMLHeadingElement
    head: HTMLHeadElement
    header: HTMLElement
    hgroup: HTMLElement
    hr: HTMLHRElement
    html: HTMLHtmlElement
    i: HTMLElement
    iframe: HTMLIFrameElement
    img: HTMLImageElement
    input: HTMLInputElement
    ins: HTMLModElement
    kbd: HTMLElement
    keygen: HTMLElement
    label: HTMLLabelElement
    legend: HTMLLegendElement
    li: HTMLLIElement
    link: HTMLLinkElement
    main: HTMLElement
    map: HTMLMapElement
    mark: HTMLElement
    menu: HTMLElement
    menuitem: HTMLElement
    meta: HTMLMetaElement
    meter: HTMLMeterElement
    nav: HTMLElement
    noindex: HTMLElement
    noscript: HTMLElement
    object: HTMLObjectElement
    ol: HTMLOListElement
    optgroup: HTMLOptGroupElement
    option: HTMLOptionElement
    output: HTMLOutputElement
    p: HTMLParagraphElement
    param: HTMLParamElement
    picture: HTMLElement
    pre: HTMLPreElement
    progress: HTMLProgressElement
    q: HTMLQuoteElement
    rp: HTMLElement
    rt: HTMLElement
    ruby: HTMLElement
    s: HTMLElement
    samp: HTMLElement
    search: HTMLElement
    slot: HTMLSlotElement
    script: HTMLScriptElement
    section: HTMLElement
    select: HTMLSelectElement
    small: HTMLElement
    source: HTMLSourceElement
    span: HTMLSpanElement
    strong: HTMLElement
    style: HTMLStyleElement
    sub: HTMLElement
    summary: HTMLElement
    sup: HTMLElement
    table: HTMLTableElement
    template: HTMLTemplateElement
    tbody: HTMLTableSectionElement
    td: HTMLTableDataCellElement
    textarea: HTMLTextAreaElement
    tfoot: HTMLTableSectionElement
    th: HTMLTableHeaderCellElement
    thead: HTMLTableSectionElement
    time: HTMLTimeElement
    title: HTMLTitleElement
    tr: HTMLTableRowElement
    track: HTMLTrackElement
    u: HTMLElement
    ul: HTMLUListElement
    var: HTMLElement
    video: HTMLVideoElement
    wbr: HTMLElement
    webview: HTMLWebViewElement
}

/**
 * Every SVG tag name with a motion component.
 */
export type SVGElements =
    | "animate"
    | "circle"
    | "defs"
    | "desc"
    | "ellipse"
    | "g"
    | "image"
    | "line"
    | "filter"
    | "marker"
    | "mask"
    | "metadata"
    | "path"
    | "pattern"
    | "polygon"
    | "polyline"
    | "rect"
    | "stop"
    | "svg"
    | "switch"
    | "symbol"
    | "text"
    | "tspan"
    | "use"
    | "view"
    | "clipPath"
    | "feBlend"
    | "feColorMatrix"
    | "feComponentTransfer"
    | "feComposite"
    | "feConvolveMatrix"
    | "feDiffuseLighting"
    | "feDisplacementMap"
    | "feDistantLight"
    | "feDropShadow"
    | "feFlood"
    | "feFuncA"
    | "feFuncB"
    | "feFuncG"
    | "feFuncR"
    | "feGaussianBlur"
    | "feImage"
    | "feMerge"
    | "feMergeNode"
    | "feMorphology"
    | "feOffset"
    | "fePointLight"
    | "feSpecularLighting"
    | "feSpotLight"
    | "feTile"
    | "feTurbulence"
    | "foreignObject"
    | "linearGradient"
    | "radialGradient"
    | "textPath"

export type ForwardRefComponent<T, P> = { readonly $$typeof: symbol } & ((
    props: PropsWithoutRef<P> & RefAttributes<T>
) => JSX.Element)

type AttributesWithoutMotionProps<Attributes> = {
    [K in Exclude<keyof Attributes, keyof MotionProps>]?: Attributes[K]
}

/**
 * The props of `motion[Tag]`: the element's props and the motion props.
 */
export type HTMLMotionProps<Tag extends keyof HTMLElements> =
    AttributesWithoutMotionProps<JSX.IntrinsicElements[Tag]> & MotionProps

export type HTMLMotionComponents = {
    [K in keyof HTMLElements]: ForwardRefComponent<
        HTMLElements[K],
        HTMLMotionProps<K>
    >
}

interface SVGAttributesWithoutMotionProps<T>
    extends Pick<
        SVGAttributes<T>,
        Exclude<keyof SVGAttributes<T>, keyof MotionProps>
    > {}

/**
 * Every SVG attribute, as a value or a motion value.
 */
export type SVGAttributesAsMotionValues<T> = MakeMotion<
    SVGAttributesWithoutMotionProps<T>
>

export type UnwrapSVGFactoryElement<F> = F extends React.SVGProps<infer P>
    ? P
    : never

/**
 * The props of `motion[SVGTag]`: SVG attributes (each can be a motion
 * value) and the motion props.
 */
export interface SVGMotionProps<T>
    extends SVGAttributesAsMotionValues<T>,
        MotionProps {
    /** The `x` attribute, where `x` is the transform. */
    attrX?: number | string | MotionValue
    /** The `y` attribute, where `y` is the transform. */
    attrY?: number | string | MotionValue
    /** The `scale` attribute, where `scale` is the transform. */
    attrScale?: number | MotionValue
}

export type SVGMotionComponents = {
    [K in SVGElements]: ForwardRefComponent<
        UnwrapSVGFactoryElement<JSX.IntrinsicElements[K]>,
        SVGMotionProps<UnwrapSVGFactoryElement<JSX.IntrinsicElements[K]>>
    >
}

export type DOMMotionComponents = HTMLMotionComponents & SVGMotionComponents

/**
 * The props of `motion.create(Component)`: its own props and the motion
 * props.
 */
export type MotionComponentProps<Props> = {
    [K in Exclude<keyof Props, keyof MotionProps>]?: Props[K]
} & MotionProps

/**
 * A component made by `motion.create(Component)` (or `motion.create(tag)`).
 */
export type MotionComponent<T, P> = T extends keyof DOMMotionComponents
    ? DOMMotionComponents[T]
    : React.ComponentType<
          Omit<MotionComponentProps<P>, "children"> & {
              children?: "children" extends keyof P
                  ? P["children"] | MotionComponentProps<P>["children"]
                  : MotionComponentProps<P>["children"]
          }
      >

type ComponentProps<Props> = PropsWithoutRef<Props & MotionProps> &
    RefAttributes<SVGElement | HTMLElement>

export type CustomDomComponent<Props> = React.ComponentType<
    ComponentProps<Props>
>

export interface MotionComponentOptions {
    /** Pass motion props through to the component. */
    forwardMotionProps?: boolean
    /** Whether the component renders an HTML or SVG element. */
    type?: "html" | "svg"
}

/**
 * `motion.create(Component, options)`.
 */
export interface CreateMotionComponent {
    <Props, TagName extends keyof DOMMotionComponents | string = "div">(
        Component: TagName | string | React.ComponentType<Props>,
        options?: MotionComponentOptions
    ): MotionComponent<TagName, Props>
}

/**
 * `motion` and `m`: a component for every tag (`motion.div`), and
 * `create` for other components.
 */
export type MotionProxy = DOMMotionComponents & {
    create: CreateMotionComponent
}

export interface AnimatePresenceProps {
    children?: ReactNode
    /** Set to false to skip the enter animation of the first children. */
    initial?: boolean
    /** Passed to the variant functions of exiting children. */
    custom?: any
    mode?: "sync" | "wait" | "popLayout"
    onExitComplete?(): void
    /** Exit when an ancestor `AnimatePresence` removes this one. */
    propagate?: boolean
    presenceAffectsLayout?: boolean
    /** Where `popLayout` adds its styles (default `document.head`). */
    root?: HTMLElement | ShadowRoot
    anchorX?: "left" | "right"
    anchorY?: "top" | "bottom"
}

export type ReducedMotionConfig = "always" | "never" | "user"

export interface MotionConfigProps {
    children?: ReactNode
    /** The default transition of components inside. */
    transition?: Transition
    reducedMotion?: ReducedMotionConfig
    transformPagePoint?: (point: Point) => Point
    /** Decides which props reach DOM elements. */
    isValidProp?: (key: string) => boolean
    /** A nonce for the styles `popLayout` adds. */
    nonce?: string
    /** Render values without animating them (such as on the server). */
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
