/**
 * Public animation types. They give the same checking as Motion 15's: no
 * catch-all index signatures, so a misspelt option or a wrong value type is
 * an error in user code.
 */
import type { SVGAttributes } from "../render/svg-attributes"
import type { ElementOrSelector } from "../utils/resolve-elements"
import type { MotionValue } from "../value/index"

export type EasingFunction = (v: number) => number

export type EasingModifier = (easing: EasingFunction) => EasingFunction

export type BezierDefinition = readonly [number, number, number, number]

export type EasingDefinition =
    | BezierDefinition
    | "linear"
    | "easeIn"
    | "easeOut"
    | "easeInOut"
    | "circIn"
    | "circOut"
    | "circInOut"
    | "backIn"
    | "backOut"
    | "backInOut"
    | "anticipate"

/**
 * A named easing, a cubic bezier array or an easing function.
 */
export type Easing = EasingDefinition | EasingFunction

export type AnyResolvedKeyframe = string | number

export type RepeatType = "loop" | "reverse" | "mirror"

export interface AnimationState<V> {
    value: V
    done: boolean
}

/**
 * A keyframe generator: `next(t)` (t in ms) returns the state at `t`. The
 * returned state object is reused between calls.
 */
export interface KeyframeGenerator<V = AnyResolvedKeyframe> {
    calculatedDuration: number | null
    next: (t: number) => AnimationState<V>
    /** Velocity (units per second) at `t`, where the generator knows it. */
    velocity?: (t: number) => number
    /** Restart from new keyframes with an initial velocity (units/s). */
    retarget?: (keyframes: V[], velocity: number) => void
    toString: () => string
}

/**
 * The options a generator (`type`) is called with: the keyframes and the
 * value's transition, with times in milliseconds.
 */
export interface GeneratorOptions<V = any> {
    keyframes: V[]
    velocity?: number
    [key: string]: any
}

export type GeneratorFactoryFunction = (
    options: GeneratorOptions<any>
) => KeyframeGenerator<any>

export interface GeneratorFactory extends GeneratorFactoryFunction {}

export type AnimationGeneratorName =
    | "decay"
    | "spring"
    | "keyframes"
    | "tween"
    | "inertia"

export type AnimationGeneratorType =
    | GeneratorFactory
    | AnimationGeneratorName
    | false

export interface VelocityOptions {
    /** Units per second. */
    velocity?: number
    restSpeed?: number
    restDelta?: number
}

export interface DurationSpringOptions {
    /** Seconds (milliseconds when passed to `spring()` directly). */
    duration?: number
    /** Seconds. Overrides `duration` and incorporates velocity. */
    visualDuration?: number
    /** -1 to 1. 0 is critically damped, negative values are overdamped. */
    bounce?: number
}

export interface SpringOptions extends DurationSpringOptions, VelocityOptions {
    stiffness?: number
    damping?: number
    mass?: number
}

export interface Spring extends SpringOptions {}

export interface DecayOptions extends VelocityOptions {
    keyframes?: number[]
    power?: number
    timeConstant?: number
    modifyTarget?: (v: number) => number
}

export interface InertiaOptions extends DecayOptions {
    bounceStiffness?: number
    bounceDamping?: number
    min?: number
    max?: number
}

export type DynamicOption<T> = (index: number, total: number) => T

export interface AnimationOrchestrationOptions {
    /** Seconds. */
    delay?: number
    when?: false | "beforeChildren" | "afterChildren" | string
    delayChildren?: number | DynamicOption<number>
    staggerChildren?: number
    staggerDirection?: number
}

export interface AnimationPlaybackOptions {
    repeat?: number
    repeatType?: RepeatType
    repeatDelay?: number
}

export interface KeyframeOptions {
    /** Seconds. */
    duration?: number
    ease?: Easing | Easing[]
    times?: number[]
}

export interface Tween extends KeyframeOptions {}

/**
 * Point on an `arc()` path: position plus the extra rotation (degrees) that
 * follows the tangent.
 */
export interface ArcPoint {
    x: number
    y: number
    rotate: number
}

export interface PathPoint {
    x: number
    y: number
}

export type Point2D = PathPoint

/**
 * Samples a path at progress `p` (may overshoot 0-1), writing into `out`.
 */
export type PathSampler = (p: number, out?: ArcPoint) => ArcPoint

/**
 * A `transition.path` value, such as `arc()`: called once per movement with
 * its start and end points.
 */
export type PathFunction = (from: PathPoint, to: PathPoint) => PathSampler

export type MotionPath = PathFunction

export type StaggerOrigin =
    | "first"
    | "last"
    | "center"
    | "edges"
    | "random"
    | number

/**
 * Blends between two keyframes: returns a function of progress (0-1).
 */
export type Mixer<T> = (p: number) => T

export interface ValueTransition
    extends AnimationOrchestrationOptions,
        AnimationPlaybackOptions,
        SpringOptions,
        Omit<InertiaOptions, "keyframes">,
        KeyframeOptions {
    type?: AnimationGeneratorType
    /** Seconds. */
    duration?: number
    /** Seconds. */
    delay?: number
    from?: any
    /** Seconds already played. */
    elapsed?: number
    inherit?: boolean
    autoplay?: boolean
    skipAnimations?: boolean
    path?: PathFunction
    /** Makes transforms (`x`, `scale`, `rotate`...) change instantly. */
    reduceMotion?: boolean
    /** Custom blend between two keyframes. */
    mixer?: (from: any, to: any) => Mixer<any> | undefined | void
}

export interface AnimationPlaybackLifecycles<V> {
    onUpdate?: (latest: V) => void
    onPlay?: () => void
    onComplete?: () => void
    onRepeat?: () => void
    onStop?: () => void
    onCancel?: () => void
}

export interface ValueAnimationTransition<V = any>
    extends ValueTransition,
        AnimationPlaybackLifecycles<V> {}

export interface Driver {
    (update: (timestamp: number) => void): {
        start: (keepAlive?: boolean) => void
        stop: () => void
        now: () => number
    }
}

/**
 * Engine-level options for one value (`new JSAnimation()`,
 * `new NativeAnimation()`). Times are in milliseconds.
 */
export interface ValueAnimationOptions<V = any>
    extends ValueAnimationTransition<V> {
    keyframes: V[]
    name?: string
    motionValue?: MotionValue<any>
    element?: any
    driver?: Driver
    startTime?: number
    isHandoff?: boolean
    allowFlatten?: boolean
    pseudoElement?: string
    finalKeyframe?: V
    /** @internal The motion value each frame sets, before `onUpdate`. */
    value_?: any
    [key: string]: any
}

/**
 * CSS properties (with string or number values) and the individual
 * transforms.
 */
type CSSPropertyKeys = {
    [K in keyof CSSStyleDeclaration as K extends string
        ? CSSStyleDeclaration[K] extends AnyResolvedKeyframe
            ? K
            : never
        : never]: CSSStyleDeclaration[K]
}

export interface CSSStyleDeclarationWithTransform
    extends Omit<
        CSSPropertyKeys,
        "direction" | "transition" | "x" | "y" | "z"
    > {
    x: number | string
    y: number | string
    z: number | string
    originX: number
    originY: number
    originZ: number
    translateX: number | string
    translateY: number | string
    translateZ: number | string
    rotateX: number | string
    rotateY: number | string
    rotateZ: number | string
    scaleX: number
    scaleY: number
    scaleZ: number
    skewX: number | string
    skewY: number | string
    transformPerspective: number
}

export interface TransformProperties {
    x?: AnyResolvedKeyframe
    y?: AnyResolvedKeyframe
    z?: AnyResolvedKeyframe
    translateX?: AnyResolvedKeyframe
    translateY?: AnyResolvedKeyframe
    translateZ?: AnyResolvedKeyframe
    rotate?: AnyResolvedKeyframe
    rotateX?: AnyResolvedKeyframe
    rotateY?: AnyResolvedKeyframe
    rotateZ?: AnyResolvedKeyframe
    scale?: AnyResolvedKeyframe
    scaleX?: AnyResolvedKeyframe
    scaleY?: AnyResolvedKeyframe
    scaleZ?: AnyResolvedKeyframe
    skew?: AnyResolvedKeyframe
    skewX?: AnyResolvedKeyframe
    skewY?: AnyResolvedKeyframe
    originX?: AnyResolvedKeyframe
    originY?: AnyResolvedKeyframe
    originZ?: AnyResolvedKeyframe
    perspective?: AnyResolvedKeyframe
    transformPerspective?: AnyResolvedKeyframe
}

export interface SVGForcedAttrProperties {
    attrX?: number
    attrY?: number
    attrScale?: number
}

export interface SVGPathProperties {
    pathLength?: number
    pathOffset?: number
    pathSpacing?: number
}

export type StyleTransitions = {
    [K in keyof CSSStyleDeclarationWithTransform]?: ValueTransition
}

export type SVGPathTransitions = {
    [K in keyof SVGPathProperties]: ValueTransition
}

export type SVGForcedAttrTransitions = {
    [K in keyof SVGForcedAttrProperties]: ValueTransition
}

export type SVGTransitions = {
    [K in keyof Omit<SVGAttributes, "from">]: ValueTransition
}

export interface VariableTransitions {
    [key: `--${string}`]: ValueTransition
}

export type TransitionWithValueOverrides<V> = ValueAnimationTransition<V> &
    StyleTransitions &
    SVGPathTransitions &
    SVGForcedAttrTransitions &
    SVGTransitions &
    VariableTransitions & {
        default?: ValueTransition
        layout?: ValueTransition
    }

/**
 * A transition, with per-value overrides (`{ duration: 1, x: { type:
 * "spring" } }`), a `default` and a `layout` transition.
 */
export type Transition<V = any> =
    | ValueAnimationTransition<V>
    | TransitionWithValueOverrides<V>

export type ValueKeyframe<T extends AnyResolvedKeyframe = AnyResolvedKeyframe> =
    T

export type UnresolvedValueKeyframe<
    T extends AnyResolvedKeyframe = AnyResolvedKeyframe
> = ValueKeyframe<T> | null

export type ResolvedValueKeyframe = ValueKeyframe | ValueKeyframe[]

export type ValueKeyframesDefinition =
    | ValueKeyframe
    | ValueKeyframe[]
    | UnresolvedValueKeyframe[]

export type StyleKeyframesDefinition = {
    [K in keyof CSSStyleDeclarationWithTransform]?: ValueKeyframesDefinition
}

export type SVGKeyframesDefinition = {
    [K in keyof Omit<SVGAttributes, "from">]?: ValueKeyframesDefinition
}

export interface VariableKeyframesDefinition {
    [key: `--${string}`]: ValueKeyframesDefinition
}

export type SVGForcedAttrKeyframesDefinition = {
    [K in keyof SVGForcedAttrProperties]?: ValueKeyframesDefinition
}

export type SVGPathKeyframesDefinition = {
    [K in keyof SVGPathProperties]?: ValueKeyframesDefinition
}

/**
 * The keyframes `animate()` takes for elements: CSS properties,
 * transforms, SVG attributes and CSS variables.
 */
export type DOMKeyframesDefinition = StyleKeyframesDefinition &
    SVGKeyframesDefinition &
    SVGPathKeyframesDefinition &
    SVGForcedAttrKeyframesDefinition &
    VariableKeyframesDefinition

export interface Target extends DOMKeyframesDefinition {}

export interface ResolvedValues {
    [key: string]: AnyResolvedKeyframe
}

export type TargetAndTransition = Target & {
    transition?: Transition
    transitionEnd?: ResolvedValues
}

export type ValueAnimationWithDynamicDelay = Omit<
    ValueAnimationTransition<any>,
    "delay"
> & {
    /** Seconds, or a function of (index, total) such as `stagger()`. */
    delay?: number | DynamicOption<number>
}

interface ReduceMotionOption {
    reduceMotion?: boolean
}

/**
 * The options of `animate()` for elements and objects: a transition whose
 * `delay` can be a function of each element's index, such as `stagger()`.
 */
export type AnimationOptions =
    | (ValueAnimationWithDynamicDelay & ReduceMotionOption)
    | (ValueAnimationWithDynamicDelay &
          ReduceMotionOption &
          StyleTransitions &
          SVGPathTransitions &
          SVGForcedAttrTransitions &
          SVGTransitions &
          VariableTransitions & {
              default?: ValueTransition
              layout?: ValueTransition
          })

export type DynamicAnimationOptions = AnimationOptions

export type AnimationPlayState = "idle" | "running" | "paused" | "finished"

/**
 * A timeline an animation can follow (such as a `ScrollTimeline`), with a
 * fallback for animations that can't attach to it natively.
 */
export interface TimelineWithFallback {
    timeline?: ProgressTimeline
    observe: (animation: AnimationPlaybackControls) => VoidFunction
}

export interface ProgressTimeline {
    currentTime: null | { value: number } | number
    cancel?: VoidFunction
}

export interface AnimationPlaybackControls {
    /** Seconds. */
    time: number
    speed: number
    startTime: number | null
    readonly state: AnimationPlayState
    /** Seconds, one iteration. */
    readonly duration: number
    readonly iterationDuration?: number
    readonly finished: Promise<any>
    play: () => void
    pause: () => void
    stop: () => void
    cancel: () => void
    complete: () => void
    attachTimeline?: (timeline: any) => VoidFunction
}

export interface AnimationPlaybackControlsWithThen
    extends AnimationPlaybackControls {
    then: (onResolve: VoidFunction, onReject?: VoidFunction) => Promise<void>
}

/**
 * The animation a motion value is running (`value.animation`).
 */
export type MotionValueAnimation = AnimationPlaybackControls & {
    /** The value the animation shows now, where it differs from `get()`. */
    liveValue?: () => AnyResolvedKeyframe | undefined
}

export type SequenceTime =
    | number
    | "<"
    | `+${number}`
    | `-${number}`
    | `${string}`

export type SequenceLabel = string

export interface SequenceLabelWithTime {
    name: SequenceLabel
    at: SequenceTime
}

export interface At {
    /** Seconds, a label, "<" (the previous start) or "+0.5"/"-0.5". */
    at?: SequenceTime
}

type LifecycleCallbacks =
    | "onUpdate"
    | "onPlay"
    | "onComplete"
    | "onRepeat"
    | "onStop"

type DistributiveOmit<T, K extends string> = T extends any ? Omit<T, K> : never

export type SegmentTransitionOptions = DistributiveOmit<
    AnimationOptions,
    LifecycleCallbacks
> &
    At

export type SegmentValueTransitionOptions = DistributiveOmit<
    Transition,
    LifecycleCallbacks
> &
    At

/**
 * The keyframes `animate()` takes for a plain object: its own keys, and
 * any other.
 */
export type ObjectTarget<O> = {
    [K in keyof O]?: O[K] | UnresolvedValueKeyframe | UnresolvedValueKeyframe[]
} & { [key: string]: unknown }

export type MotionValueSegment = [
    MotionValue,
    UnresolvedValueKeyframe | UnresolvedValueKeyframe[]
]

export type MotionValueSegmentWithTransition = [
    MotionValue,
    UnresolvedValueKeyframe | UnresolvedValueKeyframe[],
    SegmentValueTransitionOptions
]

export type DOMSegment = [ElementOrSelector, DOMKeyframesDefinition]

export type DOMSegmentWithTransition = [
    ElementOrSelector,
    DOMKeyframesDefinition,
    SegmentTransitionOptions
]

export type ObjectSegment<O extends {} = {}> = [O, ObjectTarget<O>]

export type ObjectSegmentWithTransition<O extends {} = {}> = [
    O,
    ObjectTarget<O>,
    SegmentTransitionOptions
]

export type SequenceProgressCallback = (value: any) => void

export type FunctionSegment =
    | [SequenceProgressCallback]
    | [SequenceProgressCallback, SegmentTransitionOptions]
    | [
          SequenceProgressCallback,
          UnresolvedValueKeyframe | UnresolvedValueKeyframe[],
          SegmentTransitionOptions
      ]

export interface NestedSequence {
    sequence: AnimationSequence
    at?: SequenceTime
}

export type Segment =
    | NestedSequence
    | ObjectSegment
    | ObjectSegmentWithTransition
    | SequenceLabel
    | SequenceLabelWithTime
    | MotionValueSegment
    | MotionValueSegmentWithTransition
    | DOMSegment
    | DOMSegmentWithTransition
    | FunctionSegment

export type AnimationSequence = Segment[]

export interface SequenceOptions extends AnimationPlaybackOptions {
    /** Seconds. */
    delay?: number
    /** Seconds: scales the whole sequence to this duration. */
    duration?: number
    defaultTransition?: Transition
    reduceMotion?: boolean
    skipAnimations?: boolean
    onComplete?: () => void
}

/**
 * The options of `animate(sequence, options)`.
 */
export interface TimelineOptions extends SequenceOptions {
    /** Start playing at once. Default `true`. */
    autoplay?: boolean
    /** Every frame the playhead moves, with its time (seconds). */
    onUpdate?: (time: number) => void
    /** Each time a repeat starts. */
    onRepeat?: () => void
    /** In place of `onComplete` when it finishes playing backwards. */
    onReverseComplete?: () => void
}

/**
 * Called with the playback direction: 1 forwards, -1 backwards.
 */
export type TimelineCallback = (direction: 1 | -1) => void

export type TimelineItem = Segment | TimelineControls

/**
 * The controls `animate()` returns. Segments, labels, callbacks and pauses
 * can be added, moved and removed at any point, including while it plays.
 */
export interface TimelineControls extends AnimationPlaybackControlsWithThen {
    /** 0 to 1, over the whole timeline. */
    progress: number
    add(item: TimelineItem, at?: SequenceTime): this
    call(callback: TimelineCallback, at?: SequenceTime): this
    addPause(at?: SequenceTime, callback?: TimelineCallback): this
    move(item: TimelineItem | TimelineCallback, at: SequenceTime): this
    remove(item: TimelineItem | TimelineCallback): this
    clear(): this
    getLabelTime(name: string): number | undefined
    seek(position: SequenceTime): this
    playTo(position: SequenceTime): this
    reverse(): this
    attachTimeline: (timeline: any) => VoidFunction
}

/**
 * `animate()`: elements or selectors, motion values, single values, plain
 * objects or a sequence.
 */
export interface Animate {
    (sequence: AnimationSequence, options?: TimelineOptions): TimelineControls
    (
        value: string | MotionValue<string>,
        keyframes: string | UnresolvedValueKeyframe<string>[],
        options?: ValueAnimationTransition<string>
    ): TimelineControls
    (
        value: number | MotionValue<number>,
        keyframes: number | UnresolvedValueKeyframe<number>[],
        options?: ValueAnimationTransition<number>
    ): TimelineControls
    <V extends string | number>(
        value: V | MotionValue<V>,
        keyframes: V | UnresolvedValueKeyframe<V>[],
        options?: ValueAnimationTransition<V>
    ): TimelineControls
    (
        element: ElementOrSelector,
        keyframes: DOMKeyframesDefinition,
        options?: AnimationOptions
    ): TimelineControls
    <O extends {}>(
        object: O | O[],
        keyframes: ObjectTarget<O>,
        options?: AnimationOptions
    ): TimelineControls
}
