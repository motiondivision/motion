/**
 * Public animation types. Other modules extend these; keep them permissive
 * where callers pass extra keys (per-value transitions, Plus options).
 */

export type EasingFunction = (v: number) => number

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
 * A named easing, a cubic bezier array or an easing function. Other strings
 * (CSS easings such as "ease-in" or "linear(...)") are accepted too.
 */
export type Easing = EasingDefinition | EasingFunction | (string & {})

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

export interface GeneratorOptions<V = any> {
    keyframes: V[]
    velocity?: number
    [key: string]: any
}

export type GeneratorFactory = (
    options: GeneratorOptions<any>
) => KeyframeGenerator<any>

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

export interface SpringOptions {
    /** Seconds. Overrides `duration` and incorporates velocity. */
    visualDuration?: number
    /** -1 to 1. 0 is critically damped, negative values are overdamped. */
    bounce?: number
    stiffness?: number
    damping?: number
    mass?: number
    /** Units per second. */
    velocity?: number
    restSpeed?: number
    restDelta?: number
    /** Milliseconds when passed to `spring()` directly. */
    duration?: number
}

export interface InertiaOptions {
    power?: number
    timeConstant?: number
    bounceStiffness?: number
    bounceDamping?: number
    min?: number
    max?: number
    modifyTarget?: (target: number) => number
    restSpeed?: number
    restDelta?: number
    velocity?: number
}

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

/**
 * Samples a path at progress `p` (may overshoot 0-1), writing into `out`.
 */
export type PathSampler = (p: number, out?: ArcPoint) => ArcPoint

/**
 * A `transition.path` value, such as `arc()`: called once per movement with
 * its start and end points.
 */
export type PathFunction = (from: PathPoint, to: PathPoint) => PathSampler

export type StaggerOrigin =
    | "first"
    | "last"
    | "center"
    | "edges"
    | "random"
    | number

export type DynamicOption<T> = (index: number, total: number) => T

export interface ValueTransition extends SpringOptions, InertiaOptions {
    type?: AnimationGeneratorType
    /** Seconds (milliseconds in engine-level options). */
    duration?: number
    ease?: Easing | Easing[]
    times?: number[]
    delay?: number | DynamicOption<number>
    repeat?: number
    repeatType?: RepeatType
    repeatDelay?: number
    from?: AnyResolvedKeyframe
    elapsed?: number
    when?: false | "beforeChildren" | "afterChildren"
    delayChildren?: number | DynamicOption<number>
    staggerChildren?: number
    staggerDirection?: number
    path?: PathFunction
    inherit?: boolean
    /** Makes transforms (`x`, `scale`, `rotate`...) change instantly. */
    reduceMotion?: boolean
    /** Custom blend between two keyframes. */
    mixer?: (from: any, to: any) => ((p: number) => any) | undefined | void
    onUpdate?: (latest: any) => void
    onPlay?: () => void
    onComplete?: () => void
    onStop?: () => void
    [key: string]: any
}

export interface Transition extends ValueTransition {
    default?: ValueTransition
    layout?: ValueTransition
}

export type ValueAnimationTransition<V = any> = ValueTransition & {
    onUpdate?: (latest: V) => void
}

export interface Driver {
    (update: (timestamp: number) => void): {
        start: (keepAlive?: boolean) => void
        stop: () => void
        now: () => number
    }
}

/**
 * Engine-level options for one value. Times are in milliseconds.
 */
export interface ValueAnimationOptions<V = any> extends ValueTransition {
    keyframes: V[]
    name?: string
    motionValue?: any
    element?: any
    autoplay?: boolean
    driver?: Driver
    startTime?: number
    isHandoff?: boolean
    allowFlatten?: boolean
    onUpdate?: (latest: V) => void
    /** The motion value each frame sets, before `onUpdate`. */
    value_?: any
}

export interface AnimationOptions extends Transition {
    /** Seconds, or a function of (index, total) such as stagger(). */
    delay?: number | DynamicOption<number>
    at?: number | string
}

export type AnimationPlayState = "idle" | "running" | "paused" | "finished"

export interface AnimationPlaybackControls {
    /** Seconds. */
    time: number
    speed: number
    /** Seconds, one iteration. */
    readonly duration: number
    readonly iterationDuration?: number
    readonly state: AnimationPlayState
    startTime: number | null
    readonly finished: Promise<any>
    play: () => void
    pause: () => void
    stop: () => void
    cancel: () => void
    complete: () => void
    attachTimeline?: (timeline: any) => VoidFunction
    [key: string]: any
}

export interface AnimationPlaybackControlsWithThen
    extends AnimationPlaybackControls {
    then: (onResolve: VoidFunction, onReject?: VoidFunction) => Promise<void>
}

export type MotionValueAnimation = AnimationPlaybackControls

export interface ResolvedValues {
    [key: string]: AnyResolvedKeyframe
}

export interface Target {
    [key: string]: any
}

export interface TargetAndTransition extends Target {
    transition?: Transition
    transitionEnd?: Target
}

export type DOMKeyframesDefinition = Target

export type At = number | string

export interface SequenceOptions extends AnimationOptions {
    defaultTransition?: Transition
    duration?: number
    repeat?: number
}

export type Segment = any[]

export type AnimationSequence = Segment[]
