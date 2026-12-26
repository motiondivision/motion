import type {
    AnimationDefinition,
    MotionNodeOptions,
    ResolvedValues,
    VariantLabels,
} from "../node/types"
import type { AnyResolvedKeyframe, Transition } from "../animation/types"
import type { BindAccelerated, MotionValue } from "../value"
import type { Axis, Box, TransformPoint } from "motion-utils"

// Re-export types for convenience
export type { ResolvedValues }

/**
 * @public
 */
export interface PresenceContextProps {
    id: string
    isPresent: boolean
    /**
     * Registers a child with this presence. Motion components also pass
     * their VisualElement, so `mode="popLayout"` can find the child's
     * element when the child can't be given a ref.
     */
    register: (id: string | number, node?: any) => () => void
    onExitComplete?: (id: string | number) => void
    initial?: false | VariantLabels
    custom?: any
    /**
     * When React hides children (e.g. a re-suspended Suspense boundary)
     * and shows them again, their motion values are reset to `initial`
     * so the enter animation replays. Set this to keep the values they
     * had instead.
     */
    keepValuesOnRemount?: boolean
}

/**
 * @public
 */
export type ReducedMotionConfig = "always" | "never" | "user"

/**
 * @public
 */
export interface MotionConfigContextProps {
    /**
     * Internal, exported only for usage in Framer
     */
    transformPagePoint: TransformPoint

    /**
     * Internal. Determines whether this is a static context ie the Framer canvas. If so,
     * it'll disable all dynamic functionality.
     */
    isStatic: boolean

    /**
     * Defines a new default transition for the entire tree.
     *
     * @public
     */
    transition?: Transition

    /**
     * If true, will respect the device prefersReducedMotion setting by switching
     * transform animations off.
     *
     * @public
     */
    reducedMotion?: ReducedMotionConfig

    /**
     * A custom `nonce` attribute used when wanting to enforce a Content Security Policy (CSP).
     * For more details see:
     * https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy/style-src#unsafe_inline_styles
     *
     * @public
     */
    nonce?: string

    /**
     * If true, all animations will be skipped and values will be set instantly.
     * Useful for E2E tests and visual regression testing.
     *
     * @public
     */
    skipAnimations?: boolean
}

export interface VisualState<_Instance, RenderState = any> {
    latestValues: ResolvedValues
    /**
     * The values of motion values given as props when latestValues was
     * made, so a node made later can tell which have changed since.
     */
    motionValues?: ResolvedValues
    /**
     * @deprecated Values are written by the node, which keeps no render state.
     */
    renderState?: RenderState
}

export interface VisualElementOptions<Instance, RenderState = any> {
    visualState: VisualState<Instance, RenderState>
    parent?: any // VisualElement<unknown> - circular reference handled at runtime
    variantParent?: any
    presenceContext: PresenceContextProps | null
    props: MotionNodeOptions
    blockInitialAnimation?: boolean
    reducedMotionConfig?: ReducedMotionConfig
    /**
     * If true, all animations will be skipped and values will be set instantly.
     * Useful for E2E tests and visual regression testing.
     */
    skipAnimations?: boolean
    /**
     * Explicit override for SVG detection. When true, uses SVG rendering;
     * when false, uses HTML rendering. If undefined, auto-detects.
     */
    isSVG?: boolean
}

export interface VisualElementEventCallbacks {
    BeforeLayoutMeasure: () => void
    LayoutMeasure: (layout: Box, prevLayout?: Box) => void
    LayoutUpdate: (layout: Axis, prevLayout: Axis) => void
    Update: (latest: ResolvedValues) => void
    AnimationStart: (definition: AnimationDefinition) => void
    AnimationComplete: (definition: AnimationDefinition) => void
    LayoutAnimationStart: () => void
    LayoutAnimationComplete: () => void
    SetAxisTarget: () => void
    Unmount: () => void
}

export interface LayoutLifecycles {
    onBeforeLayoutMeasure?(box: Box): void
    onLayoutMeasure?(box: Box, prevBox: Box): void
    /**
     * @internal
     */
    onLayoutAnimationStart?(): void
    /**
     * @internal
     */
    onLayoutAnimationComplete?(): void
}

export type ScrapeMotionValuesFromProps = (
    props: MotionNodeOptions,
    prevProps: MotionNodeOptions,
    visualElement?: any
) => {
    [key: string]: MotionValue | AnyResolvedKeyframe
}

export type UseRenderState<RenderState = any> = () => RenderState

/**
 * Animation type for variant state management
 */
export type AnimationType =
    | "animate"
    | "whileHover"
    | "whileTap"
    | "whileDrag"
    | "whilePinch"
    | "whileFocus"
    | "whileInView"
    | "exit"

export interface FeatureClass<Props = unknown> {
    new (props: Props): any
}

export interface FeatureDefinition {
    isEnabled: (props: MotionNodeOptions) => boolean
    Feature?: FeatureClass<unknown>
    ProjectionNode?: any
    MeasureLayout?: any

    /**
     * The methods that drive a projection node from a framework's commit,
     * for components that mounted before the layout feature arrived.
     */
    Lifecycle?: any

    /**
     * Fetches what plays a transform that follows a timeline, like a `y`
     * from useScroll, as part of the element's transform animation. The
     * animation feature carries it, as that needs the animation engine.
     */
    loadTransformBinder?: () => Promise<BindAccelerated>
}

export type FeatureDefinitions = {
    animation?: FeatureDefinition
    exit?: FeatureDefinition
    drag?: FeatureDefinition
    tap?: FeatureDefinition
    focus?: FeatureDefinition
    hover?: FeatureDefinition
    pan?: FeatureDefinition
    inView?: FeatureDefinition
    layout?: FeatureDefinition
    pinch?: FeatureDefinition
}
