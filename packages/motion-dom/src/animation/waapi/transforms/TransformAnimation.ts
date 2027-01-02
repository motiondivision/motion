import {
    clamp,
    Easing,
    EasingFunction,
    easingDefinitionToFunction,
    isBezierDefinition,
    isEasingArray,
} from "motion-utils"
import { frame } from "../../../frameloop/frame"
import { frameData } from "../../../frameloop/frame-data"
import { time } from "../../../frameloop/sync-time"
import {
    buildTransform,
    isDefaultTransform,
    transformFunction,
} from "../../../render/html/utils/build-transform"
import type { ResolvedValues } from "../../../render/types"
import {
    transformPropOrder,
    transformProps,
} from "../../../render/utils/keys-transform"
import type { MotionValue, Owner } from "../../../value"
import { keyframes as keyframesGenerator } from "../../generators/keyframes"
import { defaultOffset } from "../../keyframes/offsets/default"
import type { ValueTrack } from "../../MultiValueAnimation"
import { sampleDelta } from "../../utils/sample-delta"
import {
    AnyResolvedKeyframe,
    TimelineWithFallback,
    ValueAnimationOptions,
} from "../../types"
import { cubicBezierAsString } from "../easing/cubic-bezier"
import { supportedWaapiEasing } from "../easing/supported"
import { canAccelerateOptions, supportsWaapi } from "../supports/waapi"
import { createStyleAnimation, setStyle } from "../../../effects/style/output"
import { acceleratedValues } from "../utils/accelerated-values"
import { generateLinearEasing } from "../utils/linear"
import { supportsLinearEasing } from "../../../utils/supports/linear-easing"
import {
    forgetLayer,
    holdTransforms,
    setCompositorLayer,
    TransformGroupHooks,
    transformGroups,
} from "./groups"

/**
 * Independent transforms (x, y, scale, rotate etc) all write to the one
 * `transform` style, so they can't each run as their own WAAPI animation.
 * Instead, every transform animation on an element joins a group. While
 * every animation in the group follows the same timing, the group composes
 * them into a single `transform` WAAPI animation of their keyframes, with
 * their easing. Each is still a value of its call's shared animation, which
 * skips it on each frame while the compositor runs it.
 *
 * Values that share a transition, as the values of one animate() call or
 * variant do, share their timing. So do the values of a sequence, which
 * hold while another moves. Values with different timing, like a hover
 * tween joining a loop, run on the main thread until the timing is shared
 * again, as does a value that can't be accelerated or a transform
 * something else keeps writing.
 *
 * Pausing, seeking and speed changes that apply to every animation in the
 * group are made to the WAAPI animation, and animations complete on its
 * finish event.
 */

interface TransformOwner extends Owner {
    current: HTMLElement
    latestValues?: Record<string, AnyResolvedKeyframe>
    getValue(key: string): MotionValue | undefined
    projection?: { isProjecting(): boolean }
}

export type TransformMember = ValueTrack

export interface TransformGroup extends TransformGroupHooks {
    /** @internal */
    tracks_: Set<TransformMember>

    /**
     * Whether the group's animations are running on the main thread.
     * @internal
     */
    isJS_: boolean

    /**
     * Whether animations are finishing because they reached their end,
     * which the WAAPI animation has already rendered.
     * @internal
     */
    isFinishing_: boolean

    /**
     * Rebuild or retime the WAAPI animation. A churn is a change it may
     * not be able to follow, like a seek or an outside write.
     * @internal
     */
    schedule_(needsBuild: boolean, isChurn?: boolean): void

    /**
     * An animation was stopped. Rebuild without it or, if it was the last,
     * end the group.
     * @internal
     */
    release_(track: TransformMember): void
    /** @internal */
    demote_(canReturn?: boolean): true | void

    /**
     * A track's time, from the WAAPI animation's progress while the group
     * runs on a scroll timeline.
     * @internal
     */
    scrollTime_?(track: TransformMember): number | null | undefined
}

/**
 * Makes a group's WAAPI animation.
 */
export type CreateAnimation = (
    keyframes: PropertyIndexedKeyframes | null,
    options: KeyframeAnimationOptions
) => Animation

/**
 * Spreads an animation's keyframes over a scroll timeline. Returns whether
 * it can.
 */
export type FitTimeline = (
    track: TransformMember,
    native: NativeKeyframes
) => boolean

/**
 * Where each animation was when the WAAPI animation was built: its time,
 * speed and whether it was held.
 */
export type BuiltState = [number, number, boolean]

/**
 * Does to a group's WAAPI animation what was done to its animations:
 * a pause, a seek, a change of speed. Only an animation with controls
 * can be, so `supportPlayback()` sets it, and a group rebuilds its WAAPI
 * animation where it's not set.
 */
export const groupSupport: {
    retime?: (
        tracks: Set<TransformMember>,
        built: Map<TransformMember, BuiltState>,
        native: Animation | undefined,
        buildAt: number | undefined,
        nativeStart: number,
        nativeLength: number,
        sleep: (delay?: number) => void,
        now: number,
        isSeek: boolean
    ) => boolean
    /**
     * Plays a group on the native scroll timeline its animations follow.
     * Set by `supportTimelines()`.
     */
    scroll?: (
        group: TransformGroup,
        timeline: TimelineWithFallback,
        compose: (fit: FitTimeline) => Composed | null | undefined,
        create: CreateAnimation
    ) => void
} = {}

/**
 * An easing as WAAPI runs it, or a function that traces one WAAPI doesn't
 * have. A trace samples the whole curve, and keyframes that are sampled
 * don't use it, so it's only made when it's read.
 */
export type NativeEasing = string | (() => string)

/**
 * How an animation runs as WAAPI keyframes: [start, duration, iterations,
 * direction, speed, offsets, values, easings].
 */
export type NativeKeyframes = [
    start: number,
    duration: number,
    iterations: number,
    direction: PlaybackDirection,
    speed: number,
    offsets: number[],
    values: AnyResolvedKeyframe[],
    easings: NativeEasing[]
]

export type Composed = [
    start: number,
    duration: number,
    iterations: number,
    direction: PlaybackDirection,
    speed: number,
    offsets: number[],
    props: Record<string, AnyResolvedKeyframe[]>,
    easing?: string[]
]

/**
 * Sample at the interruption sampling rate, up to a cap for long
 * animations.
 */
const maxSamples = 50

/**
 * One timer for every callback due at the same millisecond, as when many
 * elements' animations end together. Returns a function that cancels it.
 */
const timers = new Map<number, Set<VoidFunction>>()
const after = (at: number, now: number, callback: VoidFunction) => {
    at = Math.ceil(at)
    let due = timers.get(at)
    if (!due) {
        const callbacks = (due = new Set())
        timers.set(at, due)
        setTimeout(() => {
            timers.delete(at)
            callbacks.forEach((callback) => callback())
        }, at - now)
    }
    due.add(callback)
    return () => due!.delete(callback)
}

/**
 * The gap between samples: a frame, so no two are needed in one.
 */
const sampleStep = 16

/**
 * If an outside write, or a seek the WAAPI animation can't follow,
 * happens again within this window, the group is being driven every
 * frame (scrubbing, drag), which is cheaper on the main thread than
 * rebuilding the WAAPI animation every frame.
 */
const churnWindow = 100

/**
 * The last trace of each easing WAAPI can't run into linear(), with its
 * number of samples, so the elements that share an easing and duration
 * trace it once.
 */
const traced = new WeakMap<EasingFunction, [number, string]>()

const trace = (ease: EasingFunction, samples: number) => {
    let last = traced.get(ease)
    if (last?.[0] !== samples) {
        traced.set(
            ease,
            (last = [samples, generateLinearEasing(ease, samples + 1, 1)])
        )
    }
    return last[1]
}

/**
 * An easing as WAAPI runs it: a native one by name (excluding CSS
 * cubic-bezier approximations of JS math easings), a bezier by its
 * values, and anything else traced into linear().
 */
const toNativeEasing = (ease: Easing, samples: number): NativeEasing => {
    if (isBezierDefinition(ease)) return cubicBezierAsString(ease)
    const native =
        typeof ease === "string" &&
        supportedWaapiEasing[ease as keyof typeof supportedWaapiEasing]
    if (native && native[0] !== "c") return native
    const easing = easingDefinitionToFunction(ease)
    return () => trace(easing, samples)
}

const readEasing = (ease?: NativeEasing) =>
    typeof ease === "function" ? ease() : ease

const isSameEasing = (a: NativeEasing, b?: NativeEasing) =>
    a === b || readEasing(a) === readEasing(b)

const byTime = (a: number, b: number) => a - b

const getOwner = (options: ValueAnimationOptions<any>) =>
    options.motionValue!.owner as TransformOwner

const getGroup = (element: Element) =>
    transformGroups.get(element) as TransformGroup | undefined

/**
 * Whether an animation has ended, so can leave its group.
 */
const hasEnded = ({ state }: TransformMember) =>
    state === "idle" || state === "finished"

/**
 * Whether a track is held (paused or speed 0) and not on a native scroll
 * timeline.
 */
export const isHeld = (track: TransformMember) =>
    !track.scrollTimeline_ && (track.parent_.holdTime_ !== null || !track.speed)

/**
 * When a track stops moving, in document time (Infinity if it repeats forever).
 */
const endTime = (track: TransformMember) =>
    track.startTime! +
    ((track.options.delay || 0) + track.totalDuration_) / track.speed

/**
 * A motion value holds where an animation left it. A value that starts
 * where the element already is isn't written, so the owner's latest
 * values don't have it. Those hold the keys that have no motion value.
 */
const read = (owner: TransformOwner, key: string) => {
    const value = owner.getValue(key)
    return value ? value.get() : owner.latestValues?.[key]
}

/**
 * A transform's part of a keyframe, added in transformPropOrder. Every key
 * is written, even at its default, so each keyframe has the same list of
 * functions and the browser interpolates them one by one.
 */
const toFunction = (key: string, value: AnyResolvedKeyframe) =>
    transformFunction(key, value) + " "

/**
 * How a value joins its element's group. Only property animations pass
 * this to the shared clock, so an animation of a number or layout
 * progress doesn't bring in the code to compose a transform.
 */
const composition = { canAccelerate: canAccelerateTransform, join: joinGroup }
export type TransformComposition = typeof composition

/**
 * The values of an animate() call that join its element's group: its
 * transforms, and, if the call animates one of those, its other
 * compositor values, like opacity, which then share one WAAPI animation.
 * Alone, opacity is quicker to start on an animation of its own.
 */
export const getTransformComposition = (
    name: string,
    motionValue: MotionValue,
    composes?: boolean
) =>
    ((name !== "pathRotation" && transformProps.has(name)) ||
        (composes && name !== "transform" && acceleratedValues.has(name))) &&
    motionValue.owner?.current instanceof HTMLElement &&
    supportsWaapi() &&
    /**
     * The group builds its animations with new KeyframeEffect(), which
     * some renderers with Element.animate, like crawlers', don't have.
     */
    typeof KeyframeEffect !== "undefined" &&
    supportsLinearEasing()
        ? composition
        : undefined

function canAccelerateTransform(options: ValueAnimationOptions<any>) {
    const owner = getOwner(options)

    return (
        /**
         * A literal transform, or pathRotation, replaces or adds to the
         * transform we'd build. styleEffect builds its own as "none".
         */
        (read(owner, "transform") || "none") === "none" &&
        !read(owner, "pathRotation") &&
        /**
         * Layout animations write transform every frame.
         */
        !owner.projection?.isProjecting() &&
        /**
         * onUpdate, transformTemplate, inertia and custom mixers stay on
         * the main thread. Mixer is asked last, as it's user code.
         */
        canAccelerateOptions(options, true)
    )
}

/**
 * This animation as WAAPI keyframes, if WAAPI can run it: keyframes
 * with easings it has or can trace, that repeat as it does. Undefined if
 * it can't, so the group runs on the main thread.
 */
function nativeOf(track: TransformMember): NativeKeyframes | undefined {
    const {
        startTime,
        calculatedDuration_: calculatedDuration,
        resolvedDuration_: resolvedDuration,
        totalDuration_: totalDuration,
        options,
    } = track
    const { speed } = track
    const { keyframes, repeat, repeatType, repeatDelay, type, delay } = options
    const samples = clamp(
        2,
        maxSamples,
        Math.ceil(calculatedDuration / sampleDelta)
    )
    let { ease, times } = options
    let offsets = times || defaultOffset(keyframes)
    let easings: NativeEasing[]

    if (
        !(resolvedDuration < Infinity) ||
        !speed ||
        repeatType === "mirror" ||
        offsets.length !== keyframes.length ||
        offsets[0] ||
        offsets[offsets.length - 1] !== 1 ||
        offsets.some((o, i) => i && o <= offsets[i - 1])
    ) {
        return
    }

    if (type === keyframesGenerator) {
        ease ??= "easeInOut"
        easings = offsets
            .slice(1)
            .map((_, i) =>
                toNativeEasing(
                    isEasingArray(ease!) ? ease[i] || "linear" : ease!,
                    samples
                )
            )
    } else {
        /**
         * A spring moves between two keyframes along its own curve,
         * which is traced from its values. One that starts and ends
         * at the same value, which only its velocity moves, or that
         * moves between values that aren't numbers, is sampled.
         */
        const from = parseFloat(keyframes[0] as string)
        const range = parseFloat(keyframes[1] as string) - from
        if (!(Math.abs(range) > 0)) return

        offsets = [0, 1]
        let curve: string | undefined
        easings = [
            () =>
                (curve ||= generateLinearEasing(
                    (p) =>
                        (parseFloat(
                            track.sampleTime_(
                                delay! + p * calculatedDuration,
                                true
                            ) as string
                        ) -
                            from) /
                        range,
                    samples + 1,
                    1
                )),
        ]
    }

    /**
     * A repeat delay holds the last keyframe for its share of each
     * iteration, and the animation ends with its last iteration, before
     * that one's delay. A reversed iteration starts back straight after
     * the hold, and then holds the first keyframe. WAAPI reverses a whole
     * iteration, hold included, so half the hold goes at each end of it,
     * and the animation starts half a hold in.
     */
    let values = keyframes as AnyResolvedKeyframe[]
    let start = startTime! + delay! / speed
    const duration = repeat ? resolvedDuration : totalDuration
    let iterations = repeat! + 1
    const isReversed = repeatType === "reverse"

    if (repeat && repeatDelay) {
        const share = calculatedDuration / resolvedDuration
        const lead = isReversed ? (1 - share) / 2 : 0
        offsets = [...offsets.map((o) => lead + o * share), 1]
        values = [...values, values[values.length - 1]]
        easings.push("linear")
        if (isReversed) {
            offsets.unshift(0)
            values.unshift(values[0])
            easings.unshift("linear")
            start -= (lead * resolvedDuration) / speed
        }
        iterations -= 1 - share - lead
    }

    return [
        start,
        duration,
        iterations,
        repeat && isReversed ? "alternate" : "normal",
        speed,
        offsets,
        values,
        easings,
    ]
}

/**
 * What the last group composed, and from what, as the elements of one
 * call usually compose the same keyframes. Kept until the end of the
 * frame.
 */
let lastComposed: [unknown[], Composed, boolean] | undefined

const isSameList = (a: unknown[], b: unknown[]) =>
    a.length === b.length && a.every((v, i) => v === b[i])

/**
 * Groups that build straight after the current task build in one
 * microtask, rather than one each.
 */
let builds: VoidFunction[] | undefined

/**
 * How long before it starts a WAAPI animation is built.
 */
const buildAhead = 100

const buildSoon = (build: VoidFunction) => {
    builds ||
        queueMicrotask(() => {
            const queue = builds!
            builds = undefined
            queue.forEach((build) => build())
        })
    ;(builds ||= []).push(build)
}

/**
 * Add an animation to its element's group, made if there isn't one.
 */
function joinGroup(track: TransformMember) {
    const owner = getOwner(track.options)
    const group = getGroup(owner.current) || createGroup(owner)
    group.tracks_.add(track)
    return group
}

function createGroup(owner: TransformOwner): TransformGroup {
    const element = owner.current
    const tracks = new Set<TransformMember>()

    /**
     * Transforms that aren't animating, as built into the WAAPI animation.
     */
    let statics: Record<string, AnyResolvedKeyframe | undefined> = {}
    /**
     * The transforms in the WAAPI animation, in order.
     */
    let keys: string[] = []
    /**
     * Its other compositor values, like opacity, which share its WAAPI
     * animation rather than having one each.
     */
    let extras: string[] = []
    /**
     * Every value it has composed, which it writes back as inline styles
     * when the WAAPI animation stops.
     */
    const committed = new Set<string>()
    const built = new Map<TransformMember, BuiltState>()
    /**
     * Builds the WAAPI animation shortly before it starts.
     */
    let wakeTimer: ReturnType<typeof setTimeout> | undefined
    const wake = () => schedule(true)
    /**
     * Each group waiting to build has a timer of its own. Waking several
     * at once, or from one queue of them all, costs more per frame.
     */
    const sleep = (delay?: number) => {
        clearTimeout(wakeTimer)
        delay === undefined || (wakeTimer = setTimeout(wake, delay))
    }
    /**
     * How long after it was last built to build it, while waiting.
     */
    let buildAt: number | undefined
    /**
     * The WAAPI animation, when it starts relative to when the group was
     * built and how long it runs.
     */
    let native: Animation | undefined
    let nativeStart = 0
    let nativeLength = 0
    let needsBuild = false
    let isScheduled = false
    /**
     * A WAAPI animation composed from animations with different timing
     * runs on past the end of each of them but the last, which finish on a timer without
     * rebuilding it.
     */
    let cancelEnd: VoidFunction | undefined
    let isComposed = false
    let isEndOnly = false
    /**
     * Animations have ended that the WAAPI animation still plays, so it
     * can't be retimed for the others.
     */
    let isStale = false
    let isEnded = false
    let hasChurned = false
    let lastChurn = -Infinity

    /**
     * Write the transform as an inline style, from the motion values, as
     * the renderer would.
     */
    const commit = () => {
        const values: ResolvedValues = {}
        let hasTransform
        for (const key of transformPropOrder) {
            const value = read(owner, key)
            if (value !== undefined) hasTransform = values[key] = value
        }
        committed.forEach((key) => {
            const value = read(owner, key)
            if (value !== undefined) setStyle(element, key, value)
        })
        /**
         * Without transform motion values, the element's own transform,
         * as from a stylesheet, is left alone.
         */
        hasTransform !== undefined &&
            setStyle(element, "transform", buildTransform(values, {}))
    }

    /**
     * Cancel the WAAPI animation and remove its handlers, as WebKit never
     * collects an animation once it has run, nor anything its handlers
     * reference (#4034). By default the transform is committed first. The
     * renderer writes its own version on its next render.
     */
    const stop = (shouldCommit = true) => {
        shouldCommit && commit()
        clearTimeout(wakeTimer)
        cancelEnd?.()
        buildAt = undefined
        if (native) {
            native.onfinish = native.oncancel = null
            native.cancel()
            native = group.scrollTime_ = undefined
            group.isScrolling_ = false
            setCompositorLayer(group, false)
        }
    }

    /**
     * The transforms that aren't animating, and those held, as statics.
     * Those at their default are left out. Returns the animating ones.
     */
    const readStatics = (now: number) => {
        const byKey: Record<string, TransformMember> = {}
        statics = {}
        extras = []
        for (const track of tracks) {
            const { name } = track
            byKey[name] = track
            if (!transformProps.has(name)) {
                extras.push(name)
                committed.add(name)
                isHeld(track) && (statics[name] = track.sampleAt_(now))
            }
        }
        keys = transformPropOrder.filter((key) => {
            const track = byKey[key]
            if (track && !isHeld(track)) return true
            const value = (statics[key] = track
                ? track.sampleAt_(now)
                : read(owner, key))
            return value !== undefined && !isDefaultTransform(key, value)
        })
        return byKey
    }

    /**
     * Empty keyframe lists for the transform, if there are transforms,
     * and each other value.
     */
    const listsFor = () => {
        const props: Record<string, AnyResolvedKeyframe[]> = keys.length
            ? { transform: [] }
            : {}
        for (const key of extras) props[key] = []
        return props
    }

    /**
     * A WAAPI animation that starts by setting its startTime.
     */
    const create: CreateAnimation = (keyframes, options) => {
        const animation = createStyleAnimation(element, keyframes, options)
        /**
         * Something else cancelled it, so carry on on the main thread.
         */
        animation.oncancel = () => native === animation && demote()
        native || setCompositorLayer(group, true)
        return (native = animation)
    }

    /**
     * The keyframes of the composed transform, if every moving animation
     * shares its timing: when it starts, its duration, speed and repeats.
     * Each keyframe is at an offset one of them has, where the others
     * either have one too, or hold, and each span between keyframes has
     * the easing of the animations that move over it. Returns undefined
     * if they can't be composed. On a scroll timeline, each is first made
     * to fit it.
     */
    const compose = (
        byKey: Record<string, TransformMember>,
        now: number,
        fit?: FitTimeline
    ): Composed | null | undefined => {
        const natives: Record<string, NativeKeyframes> = {}
        let shared: NativeKeyframes | undefined
        let isSpread = false
        const offsets: number[] = []
        const all = keys.concat(extras)
        /**
         * The longest of the values on each spring's curve. Springs from
         * rest follow one curve however far they move, and the one that
         * comes to rest last has the others follow its easing, and end
         * with it.
         */
        const curves: Record<string, NativeKeyframes> = {}

        for (const key of all) {
            const track = byKey[key]
            if (!track || isHeld(track)) continue

            const keyframes = nativeOf(track)
            if (!keyframes || fit?.(track, keyframes) === false) return
            natives[key] = keyframes

            const { curve } = track.options
            if (curve && !(curves[curve]?.[1] >= keyframes[1])) {
                curves[curve] = keyframes
            }
        }

        for (const key in natives) {
            const keyframes = natives[key]
            const longest = curves[byKey[key].options.curve!]
            if (longest) {
                keyframes[1] = longest[1]
                keyframes[7] = longest[7]
            }

            if (shared) {
                if (
                    keyframes[2] !== shared[2] ||
                    keyframes[3] !== shared[3] ||
                    keyframes[4] !== shared[4]
                ) {
                    return
                }
                isSpread ||=
                    Math.abs(keyframes[0] - shared[0]) > 1 ||
                    Math.abs(keyframes[1] - shared[1]) > 1
            }
            shared ||= keyframes
        }

        /**
         * Nothing moves.
         */
        if (!shared) return null
        let {
            0: start,
            1: length,
            2: iterations,
            3: direction,
            4: speed,
        } = shared

        /**
         * Animations played once that start or end at different times
         * share one timeline, from the first start to the last end. Each
         * holds its first keyframe before it starts and its last after it
         * ends.
         */
        const list = Object.values(natives)
        if (isSpread) {
            if (iterations !== 1 || !(speed > 0)) return
            start = Math.min(...list.map((keyframes) => keyframes[0]))
            length = Math.max(
                ...list.map(
                    ([from, duration]) => (from - start) * speed + duration
                )
            )
            /**
             * Not across a gap where nothing moves, which would hold a
             * layer through it.
             */
            let end = start
            for (const [from, duration] of [...list].sort(
                (a, b) => a[0] - b[0]
            )) {
                if (from > end + 1) return
                end = Math.max(end, from + duration / speed)
            }
            for (const keyframes of list) {
                const lead = (keyframes[0] - start) * speed
                keyframes[5] = keyframes[5].map(
                    (offset) => (lead + offset * keyframes[1]) / length
                )
            }
        }

        for (const keyframes of list) {
            for (const offset of keyframes[5]) {
                offsets.includes(offset) || offsets.push(offset)
            }
        }

        offsets.sort(byTime)

        /**
         * Every value has a keyframe at every offset, as when they share
         * their timing, so each span has the easing of the values that
         * move over it, if they agree.
         */
        if (list.every((keyframes) => keyframes[5].length === offsets.length)) {
            const easing: NativeEasing[] = []
            const props = listsFor()
            let fits = true
            for (let i = 0; i < offsets.length; i++) {
                let transform = ""
                let ease: NativeEasing | undefined
                for (const key of all) {
                    const keyframes = natives[key]
                    const value = keyframes ? keyframes[6][i] : statics[key]!
                    const own = keyframes?.[7][i]
                    if (own && value !== keyframes[6][i + 1]) {
                        if (ease && !isSameEasing(ease, own)) fits = false
                        ease = own
                    }
                    props[key]
                        ? props[key].push(value)
                        : (transform += toFunction(key, value))
                }
                props.transform?.push(transform)
                i < offsets.length - 1 && easing.push(ease || "linear")
            }
            if (fits) {
                return [
                    start,
                    length,
                    iterations,
                    direction,
                    speed,
                    offsets,
                    props,
                    easing.map(readEasing) as string[],
                ]
            }
        }

        const canSample = iterations === 1 && !fit
        const timeAt = (offset: number) => start + (offset * length) / speed

        /**
         * The index of a value's keyframe at an offset or, if it has none,
         * of the span it's in: -1 before it starts, its last after it ends.
         */
        const indexAt = (kfOffsets: number[], offset: number) => {
            const last = kfOffsets.length - 1
            const index = kfOffsets.indexOf(offset)
            return index >= 0 || offset > kfOffsets[last]
                ? index >= 0
                    ? index
                    : last
                : kfOffsets.findIndex((o) => o > offset) - 1
        }
        /**
         * That of each value at each offset, as the samples of a span ask
         * for the same one.
         */
        const indexes: Record<string, number[]> = {}
        for (const key in natives) {
            indexes[key] = offsets.map((offset) =>
                indexAt(natives[key][5], offset)
            )
        }
        const isMovingAt = (kfValues: unknown[], index: number) =>
            index >= 0 &&
            index < kfValues.length - 1 &&
            kfValues[index] !== kfValues[index + 1]

        /**
         * The easing of each span between offsets, if every value that
         * moves over it has one it can follow exactly: its own, over a
         * span it moves across whole, or linear, which splits exactly
         * anywhere. These must agree. Undefined if not, so it's sampled
         * rather than traced: Safari runs an animation with a linear()
         * easing on the main thread.
         */
        const eases = offsets.slice(1).map((end, i) => {
            let ease: NativeEasing | undefined = "linear"
            let found: NativeEasing | undefined
            for (const key in natives) {
                const { 5: kfOffsets, 6: kfValues, 7: kfEases } = natives[key]
                const index = indexes[key][i]
                if (!isMovingAt(kfValues, index)) continue
                const own = kfEases[index]
                if (
                    ((kfOffsets[index] !== offsets[i] ||
                        kfOffsets[index + 1] !== end) &&
                        (fit || own !== "linear")) ||
                    (found && !isSameEasing(found, own))
                ) {
                    return
                }
                /**
                 * Undefined if it shares the curve of a value with fewer
                 * keyframes, so it's sampled.
                 */
                ease = found = own
            }
            return ease
        })

        /**
         * Spans that can't be followed exactly are sampled, as keyframes
         * the browser runs linearly between. Once, rather than until the
         * first value ends, so the WAAPI animation is built only once.
         * Half as densely as that would, as every keyframe adds to the
         * cost of building it and of each frame, and the straight lines
         * between them stay close to the curves.
         */
        let unfitLength = 0
        eases.forEach(
            (ease, i) =>
                ease === undefined &&
                (unfitLength += offsets[i + 1] - offsets[i])
        )
        if (unfitLength && !canSample) return
        const step = Math.max(
            (2 * sampleStep * speed) / length,
            (2 * unfitLength) / maxSamples
        )

        /**
         * One that starts too far ahead for animate() to build yet is
         * sampled again when it's built. Until then it's only sampled until
         * a value moves, which tells when that is. Only with numbers, as
         * whether a value with units can join the keyframes takes every
         * sample to know.
         */
        const isWaiting =
            unfitLength > 0 &&
            speed > 0 &&
            start - now > 2 * buildAhead &&
            list.every((keyframes) => keyframes[6].every(Number.isFinite))
        let hasMoved = false

        const keyframeOffsets: number[] = []
        const easing: string[] = []
        const props = listsFor()

        /**
         * Adds the keyframe at an offset, in the span of a row, or returns
         * true if a sampled value can't join the keyframes.
         */
        const add = (offset: number, i: number, isSample?: boolean) => {
            let transform = ""
            for (const key of all) {
                let value = statics[key]!
                if (natives[key]) {
                    const { 5: kfOffsets, 6: kfValues } = natives[key]
                    const index = indexes[key][i]
                    value = kfValues[Math.max(index, 0)]
                    if (
                        isMovingAt(kfValues, index) &&
                        (isSample || kfOffsets[index] !== offset)
                    ) {
                        const own = value
                        value = byKey[key].sampleAt_(timeAt(offset))
                        if (typeof value !== typeof own) return true
                        hasMoved ||= isWaiting && value !== own
                    }
                }
                props[key]
                    ? props[key].push(value)
                    : (transform += toFunction(key, value))
            }
            props.transform?.push(transform)
            keyframeOffsets.push(offset)
        }

        for (let i = 0; i < offsets.length; i++) {
            if (add(offsets[i], i)) return
            if (hasMoved) break
            if (i < eases.length) {
                const ease = eases[i]
                if (ease === undefined) {
                    for (
                        let o = offsets[i] + step;
                        o < offsets[i + 1] - step / 2 && !hasMoved;
                        o += step
                    ) {
                        easing.push("linear")
                        if (add(o, i, true)) return
                    }
                }
                easing.push(readEasing(ease || "linear")!)
            }
        }

        isComposed = isSpread
        return [
            start,
            length,
            iterations,
            direction,
            speed,
            keyframeOffsets,
            props,
            easing,
        ]
    }

    /**
     * The keyframes compose() makes, or those the last group made in this
     * frame, if it made them from the same values. Animations with the same
     * plan differ only by these inputs.
     */
    const composeShared = (
        byKey: Record<string, TransformMember>,
        now: number
    ) => {
        const inputs: unknown[] = [now, keys + "", extras + ""]
        for (const key of keys.concat(extras)) {
            const track = byKey[key]
            if (track && !isHeld(track)) {
                const { delay, velocity, times, keyframes } = track.options
                inputs.push(
                    track.plan_,
                    track.startTime,
                    track.speed,
                    delay,
                    velocity,
                    times + "",
                    keyframes.length,
                    ...keyframes
                )
            } else {
                inputs.push(statics[key])
            }
        }

        let composed: Composed | null | undefined
        if (lastComposed && isSameList(lastComposed[0], inputs)) {
            ;[, composed, isComposed] = lastComposed
        } else {
            composed = compose(byKey, now)
            if (!composed) return composed
            lastComposed || frame.postRender(() => (lastComposed = undefined))
            lastComposed = [inputs, composed, isComposed]
        }

        /**
         * Building replaces its keyframe lists, so it's given its own set.
         */
        const copy = [...composed] as Composed
        copy[6] = { ...composed[6] }
        return copy
    }

    /**
     * Animations whose timing isn't shared, as when one interrupts
     * another part way through, are sampled together from now until the
     * first of them ends, as keyframes the browser runs linearly between.
     * The rest are rebuilt then, from where they are. A loop that starts
     * again in that time is sampled either side of the jump (an iteration
     * ends at, not before, its boundary), so it doesn't play as a quick
     * sweep. Returns undefined if nothing finite
     * moves.
     */
    const sample = (
        byKey: Record<string, TransformMember>,
        now: number
    ): Composed | undefined => {
        let end = Infinity
        const times: number[] = []
        const moving: TransformMember[] = []

        for (const track of tracks) {
            if (track.speed < 0) return
            if (isHeld(track)) continue
            moving.push(track)
            end = Math.min(end, endTime(track))
        }
        if (!(end < Infinity)) return

        const duration = end - now
        const step = Math.max(sampleStep, duration / maxSamples)
        for (let t = now; t < end; t += step) times.push(t)
        times.push(end)

        for (const track of moving) {
            const {
                startTime,
                speed,
                resolvedDuration_: resolvedDuration,
                options,
            } = track
            const { delay, repeat, repeatType } = options
            if (!repeat || repeatType !== "loop") continue
            const start = startTime! + delay! / speed
            const cycle = resolvedDuration / speed
            for (
                let t = start + cycle * Math.ceil((now - start) / cycle);
                t < end;
                t += cycle
            ) {
                t > now && times.push(t, t + 0.01)
            }
        }
        times.sort(byTime)

        const at = (key: string, t: number) => {
            const track = byKey[key]
            return track && !isHeld(track) ? track.sampleAt_(t) : statics[key]!
        }
        const props = listsFor()
        for (const t of times) {
            let transform = ""
            for (const key of keys) transform += toFunction(key, at(key, t))
            props.transform?.push(transform)
            for (const key of extras) props[key].push(at(key, t))
        }

        return [
            now,
            duration,
            1,
            "normal",
            1,
            times.map((t) => (t - now) / duration),
            props,
        ]
    }

    /**
     * Replace the WAAPI animation with one built from now. Returns
     * undefined if the animations can't be composed.
     */
    const animate = (now: number) => {
        isStale = false
        built.clear()
        for (const track of tracks) {
            built.set(track, [track.at_(now), track.speed, isHeld(track)])
        }

        const byKey = readStatics(now)
        isComposed = false
        let composed = composeShared(byKey, now)
        composed === undefined && (composed = sample(byKey, now))
        stop(false)

        /**
         * Everything is held, so hold it with an inline style instead.
         */
        if (composed === null) {
            commit()
            return true
        }
        if (!composed) return

        let [
            start,
            duration,
            iterations,
            direction,
            speed,
            offsets,
            props,
            easing,
        ] = composed
        let endDelay = 0

        /**
         * Played once, it's built from when it starts to move until it
         * stops, as a sequence segment, holding its last keyframe until
         * the animations end.
         */
        if (iterations === 1 && speed > 0) {
            const lists = Object.values(props)
            const row = (i: number) => lists.map((list) => list[i]) + ""
            let first = 0
            let last = offsets.length - 1
            while (first < last && row(first + 1) === row(first)) first++
            while (last > first && row(last - 1) === row(last)) last--

            if (first < last) {
                const from = offsets[first]
                const span = offsets[last] - from
                start += (from * duration) / speed
                endDelay = (1 - offsets[last]) * duration
                duration *= span
                offsets = offsets
                    .slice(first, last + 1)
                    .map((offset) => (offset - from) / span)
                for (const key in props) {
                    props[key] = props[key].slice(first, last + 1)
                }
                easing &&= easing.slice(first, last)

                /**
                 * Until shortly before then, it isn't built, so a stagger or
                 * sequence doesn't make every element a compositor layer at
                 * once. Its motion values hold where it starts, for the
                 * renderer to write. Builds due in the same window run
                 * together, 100-200ms early, so a stagger changes layout
                 * once per batch rather than once per frame.
                 */
                const wait =
                    Math.floor((start - buildAhead) / buildAhead) * buildAhead -
                    now
                if (wait > 0) {
                    tracks.forEach((track) => track.sync_())
                    sleep((buildAt = wait))
                    return true
                }
            }
        }

        /**
         * Only what moves is animated, and what doesn't is held with an
         * inline style. A transform that doesn't move, even at its
         * default, would make the element a containing block. If nothing
         * moves, the empty animation still finishes the animations.
         */
        let keyframes: PropertyIndexedKeyframes | null = null
        let hasHeld = false
        for (const key in props) {
            const values = props[key]
            values.some((v) => v !== values[0])
                ? ((keyframes ||= {})[key] = values as string[])
                : (hasHeld = true)
        }
        hasHeld && commit()
        if (keyframes && offsets.length > 2) {
            keyframes.offset = offsets
            easing?.some((e) => e !== "linear") && (keyframes.easing = easing)
        }

        nativeStart = start - now
        nativeLength = duration * iterations + endDelay
        const animation = create(keyframes, {
            duration,
            iterations,
            direction,
            endDelay,
            easing: offsets.length > 2 ? "linear" : easing?.[0] || "linear",
            fill: "both",
        })
        speed !== 1 && (animation.playbackRate = speed)
        animation.startTime = time.now() + nativeStart

        /**
         * Rebuild anything that carries on past its end.
         */
        if (iterations < Infinity) animation.onfinish = wake

        return true
    }

    /**
     * If no animations are left, write where they got to and cancel the
     * WAAPI animation. Returns whether the group ended.
     */
    const end = () => {
        if (tracks.size) return false

        isEnded = true
        forgetLayer(group)
        /**
         * The element may have a newer group if this one was detached
         * (see handOffElementState).
         */
        getGroup(element) === group && transformGroups.delete(element)
        group.isJS_ || stop()
        return true
    }

    const build = () => {
        const now = time.now()

        /**
         * Finish the animations that have reached their end, which the
         * WAAPI animation has already rendered.
         */
        if (!group.isJS_) {
            group.isFinishing_ = true
            tracks.forEach((track) => {
                if (track.state !== "running" || track.scrollTimeline_) return

                const { speed } = track

                /**
                 * Played backwards, it finishes at its start.
                 */
                if (
                    !(speed > 0
                        ? endTime(track) <= now + 1
                        : speed < 0 && track.at_(now) <= 1)
                ) {
                    return
                }

                track.complete()

                /**
                 * From now it's checked for outside writes like any other
                 * static transform. If the WAAPI animation never rendered
                 * it (it was instant), rebuild with its value.
                 */
                statics[track.name] = read(owner, track.name)
                built.has(track) || (needsBuild = true)
            })
            group.isFinishing_ = false
        }

        isScheduled = false

        if (isEnded) return

        tracks.forEach((track) => hasEnded(track) && tracks.delete(track))

        if (end()) return

        let timeline: TimelineWithFallback | undefined | false = false
        for (const track of tracks) {
            const { scrollTimeline_: scrollTimeline } = track
            if (
                !track.canAccelerate_ ||
                (timeline !== false && scrollTimeline !== timeline)
            ) {
                return demote(true)
            }
            timeline = scrollTimeline
        }

        /**
         * While too many elements repaint every frame, it stays on the
         * main thread, unless it's on a scroll timeline.
         */
        if (!timeline && holdTransforms(group)) return demote(true)

        /**
         * Everything that kept the group on the main thread has finished,
         * so move the remaining animations back to the compositor.
         */
        if (group.isJS_) {
            group.isJS_ = false
            needsBuild = true
        }

        const shouldBuild = needsBuild
        const churned = hasChurned
        const endOnly = isEndOnly && native
        needsBuild = hasChurned = isEndOnly = false

        /**
         * Build one WAAPI animation on a native scroll timeline every
         * animation follows. If they can't be composed, or none of them
         * moves, there isn't one.
         */
        if (timeline) {
            built.clear()
            return groupSupport.scroll!(
                group,
                timeline,
                (fit) => {
                    const composed = compose(readStatics(now), now, fit)
                    stop(false)
                    composed || (composed === null ? commit() : demote(true))
                    return composed
                },
                create
            )
        }

        /**
         * If only an animation reached its end, which the WAAPI animation
         * holds, it carries on as it is.
         */
        isStale ||= !!endOnly
        if (
            !endOnly &&
            (shouldBuild ||
                isStale ||
                !groupSupport.retime?.(
                    tracks,
                    built,
                    native,
                    buildAt,
                    nativeStart,
                    nativeLength,
                    sleep,
                    now,
                    churned
                ))
        ) {
            if (churned) {
                if (now - lastChurn < churnWindow) return demote()
                lastChurn = now
            }
            /**
             * Timing that isn't shared runs on the main thread until it
             * is again, as when a value joining a loop ends.
             */
            if (!animate(now)) return demote(true)
        } else if (buildAt !== undefined && !churned) {
            /**
             * Still waiting to build, so the values still hold where
             * they start.
             */
            return
        }

        arm(now)

        /**
         * Held animations don't move, so set their motion values to where
         * they're held, as a JSAnimation would on its next tick. Pausing
         * and seeking schedule this, so it's once however many there are.
         */
        tracks.forEach((track) => isHeld(track) && track.sync_())
    }

    /**
     * Wake when the first animation to end before the last does, to
     * finish it.
     */
    const arm = (now: number) => {
        cancelEnd?.()
        if (!native || !isComposed) return
        let next = Infinity
        let last = 0
        for (const track of tracks) {
            if (isHeld(track) || track.speed <= 0) continue
            const end = endTime(track)
            end > now + 1 && (next = Math.min(next, end))
            last = Math.max(last, end)
        }
        next < last - 1 &&
            (cancelEnd = after(next, now, () => {
                const wasScheduled = isScheduled
                schedule(false)
                isEndOnly = !wasScheduled
            }))
    }

    const schedule = (build_: boolean, isChurn?: boolean) => {
        if (isEnded) return
        isEndOnly = false

        needsBuild ||= build_
        hasChurned ||= !!isChurn

        /**
         * Build in this frame's render step, so it's in place before
         * anything reads the DOM in postRender, or straight after the
         * current task outside of a frame.
         */
        if (!isScheduled) {
            isScheduled = true
            frameData.isProcessing
                ? frame.render(build, false, true)
                : buildSoon(build)
        }
    }

    const demote = (canReturn?: boolean): true | void => {
        /**
         * Unless only another animation is holding the group on the
         * main thread, these animations stay there until they end, even
         * if something is holding it there already.
         */
        tracks.forEach((track) => {
            track.isAccelerated_() && track.sync_()
            canReturn || (track.canAccelerate_ = false)
        })

        if (group.isJS_ || isEnded) return

        group.isJS_ = true
        built.clear()

        stop()

        /**
         * Paused animations tick too, as a JSAnimation does, so one
         * paused before its first frame still renders it.
         */
        tracks.forEach((track) => hasEnded(track) || track.parent_.js?.start())

        /**
         * Values on a native scroll timeline follow it from JS instead.
         */
        tracks.forEach((track) => track.scrollTimeline_ && track.observe())

        return true
    }

    const group: TransformGroup = {
        tracks_: tracks,
        isJS_: false,
        isFinishing_: false,
        schedule_: schedule,
        demote_: demote,

        /**
         * End the group now, rather than when it next builds, so the
         * element's transform is the caller's again as soon as its last
         * animation is stopped.
         * @internal
         */
        release_(track) {
            /**
             * Only drop the stopped animation. Others can be idle because
             * they're part way through play(), and are about to run.
             */
            hasEnded(track) && tracks.delete(track)
            end() || schedule(true)
        },

        /**
         * An outside write. Rebuild once, but if it keeps happening, move
         * to the main thread.
         * @internal
         */
        check_() {
            if (group.isJS_) return

            for (const key in statics) {
                if (
                    read(owner, key) !== statics[key] &&
                    ![...tracks].some(({ name }) => name === key)
                ) {
                    return schedule(true, true)
                }
            }
        },
    }

    transformGroups.set(element, group)

    return group
}
