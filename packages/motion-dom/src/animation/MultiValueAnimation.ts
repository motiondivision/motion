import { secondsToMilliseconds } from "motion-utils"
import { time } from "../frameloop/sync-time"
import { animateStyle, setStyle } from "../effects/style/output"
import { sampleDelta } from "./utils/sample-delta"
import { getFinalKeyframe } from "./keyframes/get-final"
import { inertia } from "./generators/inertia"
import { frameloopDriver } from "./drivers/frame"
import { generateTrack, initTrack, Track } from "./track"
import {
    AnimationPlaybackControls,
    AnimationPlaybackControlsWithThen,
    AnimationState,
    AnyResolvedKeyframe,
    KeyframeGenerator,
    TimelineWithFallback,
    ValueAnimationOptions,
} from "./types"
import { Driver, DriverControls } from "./drivers/types"
import { resolveStartTime } from "./utils/resolve-start-time"
import { notifyAnimationStart } from "./utils/notify-inspector"
import { WithPromise } from "./utils/WithPromise"
import { Mixer } from "../utils/mix/types"
import type { MotionValue } from "../value"
import type { ValuePlan } from "./animate/multi-value"
import type {
    TransformComposition,
    TransformGroup,
} from "./waapi/transforms/TransformAnimation"
import {
    forgetLayer,
    holdTransforms,
    setCompositorLayer,
} from "./waapi/transforms/groups"

/**
 * The controls of an animation that only code holding it can use:
 * what `animate()` returns, a timeline, an animation attached to scroll.
 * `supportPlayback()` adds them to the classes below. That's called by
 * the code that hands out controls, so that components, which never do,
 * don't carry them.
 */
export interface PlaybackControls {
    duration: number
    iterationDuration: number
    time: number
    play(): void
    pause(): void
    cancel(): void
    attachTimeline(timeline: TimelineWithFallback): VoidFunction
}

export interface ValueTrack<T extends AnyResolvedKeyframe = any>
    extends PlaybackControls {
    /**
     * Follow a timeline on the shared clock, from JS.
     */
    observe(): void
}

export interface MultiValueAnimation extends PlaybackControls {
    speed: number
    complete(): void
    /**
     * Follow a timeline on the shared clock, from JS.
     */
    follow(timeline: TimelineWithFallback): void
}

/**
 * One value of a MultiValueAnimation. It's the value's animation (what the motion value
 * holds and stops) and keeps what it takes to sample the value at the
 * animation's time. It has no clock of its own: a control of one value
 * controls the shared animation.
 */
export class ValueTrack<T extends AnyResolvedKeyframe = any>
    extends WithPromise
    implements Track<T>, AnimationPlaybackControlsWithThen
{
    generator!: KeyframeGenerator<T>
    /** @internal */
    mirroredGenerator_: KeyframeGenerator<T> | undefined
    /** @internal */
    mixKeyframes_: Mixer<T> | undefined
    /** @internal */
    calculatedDuration_: number
    /** @internal */
    resolvedDuration_: number
    /** @internal */
    totalDuration_: number
    /** @internal */
    delayState_?: AnimationState<T>
    name: string

    /** @internal */
    isDone_?: boolean
    /** @internal */
    isStopped_?: boolean
    /** @internal */
    isReady_?: boolean
    /** @internal */
    canAccelerate_?: boolean

    /**
     * Reads this value's keyframes from its subject, until they're read.
     * @internal
     */
    resolver_?: { cancel(): void }

    /**
     * The WAAPI animation playing this value, controlled by the shared animation with
     * the others it pools. The track still samples the value when it's
     * read or interrupted.
     * @internal
     */
    native_?: Animation

    /**
     * What it was pooled with, so a `transform` that moved to the main
     * thread can be pooled again.
     * @internal
     */
    pooled_?: [Element, [KeyframeAnimationOptions, string[] | undefined]]

    /**
     * On WAAPI, following a native scroll timeline.
     * @internal
     */
    isScrolling_?: boolean

    /**
     * A transform, composed with its element's other transforms into one
     * WAAPI animation by its group while it can be.
     */
    composition?: TransformComposition
    /** @internal */
    group_?: TransformGroup
    /** @internal */
    scrollTimeline_?: TimelineWithFallback

    /**
     * Interrupted by another animation of the same value.
     */
    stop: VoidFunction

    constructor(
        /** @internal */
        public parent_: MultiValueAnimation,
        public options: ValueAnimationOptions<T>,
        public value: MotionValue<T>,
        /** @internal */
        public plan_: ValuePlan,
        /** @internal */
        public onDone_: VoidFunction
    ) {
        super()
        this.name = options.name!
        this.calculatedDuration_ =
            this.resolvedDuration_ =
            this.totalDuration_ =
                0
        this.stop = () => stopTrack(this)
    }

    /**
     * Set the value, and call the transition's onUpdate.
     * @internal
     */
    update_(latest: T) {
        this.value.set(latest)
        this.plan_.transition_.onUpdate?.(latest)
    }

    /**
     * Keyframes are resolved: work out the generator and durations.
     * @internal
     */
    init_() {
        this.resolver_ = undefined
        if (this.isStopped_) return
        this.isReady_ = true

        /**
         * Before its type is replaced with its generator.
         */
        if (this.composition) {
            this.canAccelerate_ = this.composition.canAccelerate(this.options)
        }
        initTrack(this, this.canAccelerate_)
        this.parent_.onTrackReady(this)
        this.composition && this.parent_.state === "running" && joinTrack(this)
    }

    /**
     * Its time in ms, delay included: the shared clock's, or where a
     * native scroll timeline has it.
     * @internal
     */
    at_(timestamp: number): number {
        return (
            this.group_?.scrollTime_?.(this) ??
            timeOf(this.parent_, this, at(this.parent_, timestamp))
        )
    }

    /** @internal */
    sampleAt_(timestamp: number, resolved?: boolean) {
        return this.sampleTime_(this.at_(timestamp), resolved)
    }

    /**
     * Its value at a time in ms, delay included. Past its end that's its
     * final keyframe, unless `sampled`, which reads its generator there
     * too.
     * @internal
     */
    sampleTime_(t: number, resolved?: boolean, sampled?: boolean) {
        this.generator || initTrack(this)
        const { options, totalDuration_: totalDuration } = this
        t -= options.delay || 0
        return !sampled && t >= totalDuration && options.type !== inertia
            ? getFinalKeyframe(
                  options.keyframes,
                  options,
                  resolved ? undefined : (options as any).finalKeyframe
              )
            : generateTrack(this, Math.max(t, 0), t < 0).value
    }

    /**
     * Whether its group runs it on the compositor.
     * @internal
     */
    isAccelerated_(): boolean | undefined {
        const { group_: group } = this
        return (
            group &&
            !group.isJS_ &&
            this.canAccelerate_ &&
            !this.isDone_ &&
            group.tracks_.has(this)
        )
    }

    /**
     * A `transform` moves from WAAPI to the main thread, while too many
     * elements repaint.
     * @internal
     */
    demote_() {
        const { parent_: parent } = this
        if (!this.native_) return
        release(parent, this)
        this.generator || initTrack(this)
        parent.state === "running" && parent.driver_?.start()
    }

    /**
     * And back, from where the clock has it. One that follows a timeline
     * from the main thread stays there, as WAAPI would run it on a clock.
     * @internal
     */
    schedule_() {
        const { parent_: parent, pooled_: pooled } = this
        if (
            this.native_ ||
            this.isDone_ ||
            this.isStopped_ ||
            parent.isStopped_ ||
            parent.isCancelled_ ||
            parent.unfollow_ ||
            !pooled
        )
            return
        try {
            const native = playPooled(this, ...pooled)
            native.playbackRate = parent.playbackSpeed_
            syncNative(parent, native)
        } catch {}
    }

    /**
     * Write where the compositor has it, and its velocity, to the value.
     * @internal
     */
    sync_() {
        setNow(this, (timestamp) => this.sampleAt_(timestamp, true))
    }

    /**
     * What a group of animations holds for this value: the shared animation, while
     * the value plays in it.
     */
    get grouped(): AnimationPlaybackControls {
        return this.parent_
    }

    /**
     * The value now, while WAAPI plays it and doesn't set it.
     */
    liveValue() {
        return (this.native_ && !this.isDone_) || this.isAccelerated_()
            ? this.sampleAt_(time.now())
            : undefined
    }

    get state() {
        return this.isDone_
            ? "finished"
            : this.isStopped_
            ? "idle"
            : this.parent_.state
    }

    get startTime() {
        return this.parent_.startTime
    }

    get speed() {
        return this.parent_.playbackSpeed_
    }

    set speed(newSpeed: number) {
        this.parent_.speed = newSpeed
    }

    /**
     * Finish this value now, at its end, or played backwards, its start.
     * Inertia has no target to end at, only where it is by now.
     */
    complete() {
        if (this.isDone_) return
        this.update_(
            this.options.type === inertia
                ? this.sampleAt_(time.now())
                : endTrack(this)
        )
        finishTrack(this)
    }
}

/**
 * Join its element's transform group, which composes it from now.
 */
function joinTrack(track: ValueTrack) {
    anchor(track.parent_, time.now())
    const group = (track.group_ = track.composition!.join(track))
    group.isJS_ || group.schedule_(false)
}

function finishTrack(track: ValueTrack) {
    const { parent_: parent, group_: group } = track
    track.isDone_ || parent.numDone++
    track.isDone_ = true
    track.notifyFinished_()
    track.onDone_()
    track.pooled_ && forgetLayer(track)
    track.plan_.transition_.onComplete?.()
    group && !group.isFinishing_ && group.release_(track)
    ;(track.native_ || group) && check(parent)
}

/**
 * Its last keyframe, or played backwards, its first.
 */
function endTrack(track: ValueTrack) {
    const { options } = track
    return getFinalKeyframe(
        options.keyframes,
        options,
        (options as any).finalKeyframe,
        track.parent_.playbackSpeed_
    )
}

function stopTrack(track: ValueTrack) {
    if (track.isStopped_) return
    track.parent_.state === "idle" || track.options.onStop?.()
    track.isStopped_ = true
    track.resolver_?.cancel()
    endValue(track)
    removeTrack(track.parent_, track)
}

/**
 * What makes a shared animation follow a timeline, held here so that
 * animations that are never attached to one don't carry it.
 */
export const timelineSupport: {
    attach?: (
        animation: MultiValueAnimation,
        timeline: TimelineWithFallback
    ) => VoidFunction
} = {}

/**
 * Many values animated on one clock, as one animate() call makes them.
 * Time, speed and playback are kept once, and each frame is one loop over
 * the values rather than one animation each.
 */
export class MultiValueAnimation
    extends WithPromise
    implements AnimationPlaybackControlsWithThen
{
    state: AnimationPlayState = "idle"

    startTime: number | null

    /**
     * The driver that's controlling the animation loop. Normally this is a requestAnimationFrame loop
     * but in tests we can pass in a synchronous loop.
     */
    /** @internal */
    driver_?: DriverControls

    /** @internal */
    isStopped_?: boolean

    /**
     * The start time this animation picked for itself, until its first tick.
     */
    /** @internal */
    pendingStartTime_?: number

    /** @internal */
    calculatedDuration_: number

    /** @internal */
    totalDuration_: number

    /** @internal */
    options: ValueAnimationOptions<any>

    /**
     * The current time of the animation.
     */
    /** @internal */
    currentTime_: number

    /**
     * The time at which the animation was paused.
     */
    /** @internal */
    holdTime_: number | null

    /**
     * Playback speed as a factor. 0 would be stopped, -1 reverse and 2 double speed.
     */
    /** @internal */
    playbackSpeed_ = 1

    tracks: ValueTrack[] = []

    /**
     * Tracks still waiting on their keyframes.
     */
    /** @internal */
    numPending_: number

    /**
     * A stopped track's animation never finishes, so neither does the
     * animation's, as with a group of animations.
     */
    /** @internal */
    isInterrupted_?: boolean

    /**
     * Values that have finished.
     */
    numDone: number

    /**
     * Every value is on WAAPI, which plays and finishes it, so the clock
     * doesn't run each frame. A frame with no work lets the browser skip
     * the main thread.
     */
    /** @internal */
    isOffloaded_?: boolean

    /**
     * Stopped tracks still in `tracks`, until the next tick drops them.
     */
    /** @internal */
    numOut_: number

    /**
     * Cancelled, every value is set back to its start, the composed
     * transforms included.
     */
    /** @internal */
    isCancelled_?: boolean

    /**
     * Cancelling, so values on WAAPI are set back to their start from JS.
     */
    /** @internal */
    isCancelling_?: boolean

    /** @internal */
    unfollow_?: VoidFunction

    /**
     * This method is bound to the instance to fix a pattern where
     * animation.stop is returned as a reference from a useEffect.
     */
    stop: VoidFunction

    constructor(driver?: Driver) {
        super()
        this.startTime = this.holdTime_ = null
        this.calculatedDuration_ =
            this.totalDuration_ =
            this.currentTime_ =
            this.numPending_ =
            this.numDone =
            this.numOut_ =
                0
        this.options = { driver } as any
        this.stop = () => this.stopAnimation()
    }

    updateTime(timestamp: number) {
        // Rounding the time because floating point arithmetic is not always accurate, e.g. 3000.367 - 1000.367 =
        // 2000.0000000000002. This is a problem when we are comparing the currentTime with the duration, for
        // example.
        this.currentTime_ =
            this.holdTime_ ??
            Math.round(timestamp - this.startTime!) * this.playbackSpeed_
    }

    /**
     * Add a value. Its track joins the clock once init() is called with
     * its keyframes resolved. Internal, as a ValuePlan is.
     * @internal
     */
    add_<T extends AnyResolvedKeyframe>(
        options: ValueAnimationOptions<T>,
        value: MotionValue<T>,
        plan: ValuePlan,
        onComplete: VoidFunction
    ) {
        const track = new ValueTrack<T>(this, options, value, plan, onComplete)
        this.tracks.push(track)
        this.numPending_++
        return track
    }

    onTrackReady(track: ValueTrack, handle: unknown = track) {
        notifyAnimationStart(handle, track.options)
        this.numPending_--
        this.js?.start()
        const {
            calculatedDuration_: calculatedDuration,
            totalDuration_: totalDuration,
            options,
        } = track

        if (calculatedDuration > this.calculatedDuration_) {
            this.calculatedDuration_ = calculatedDuration
        }

        const end = totalDuration + (options.delay || 0)
        if (end > this.totalDuration_) this.totalDuration_ = end
    }

    /**
     * Start the clock, once every value is added.
     */
    start() {
        run(this)
        this.options.autoplay === false
            ? hold(this)
            : regroup(this, false, true)
        natives(this, (native) => syncNative(this, native))
    }

    /**
     * Play a track on WAAPI, pooled with the animation's other WAAPI values:
     * the shared animation controls each one directly, with timing worked out once
     * for the plan.
     */
    pool(
        track: ValueTrack,
        element: Element,
        timing: [KeyframeAnimationOptions, string[] | undefined]
    ) {
        /**
         * A `transform` makes a layer, as a group of transforms does, so
         * it follows the same rule while too many elements repaint.
         */
        if (track.name === "transform" && !timing[0].pseudoElement) {
            track.pooled_ = [element, timing]
            if (holdTransforms(track)) return track.init_()
        }

        track.resolver_ = undefined

        /**
         * Values of an element that share timing, as one call's
         * compositor values do, play in one WAAPI animation, which costs
         * the browser half as much to start and run as one each. Each
         * starts at once: a value joins the one before it while that's
         * still to start.
         */
        const key = poolKey(track, timing)
        let native: Animation
        if (
            key &&
            last?.[0] === this &&
            last[1] === element &&
            last[2] === key
        ) {
            last[4][track.name] = track.options.keyframes as any
            native = last[3]
            shares.set(native, (shares.get(native) || 1) + 1)
            ;(native.effect as KeyframeEffect).setKeyframes(last[4])
            watch((track.native_ = native), track)
        } else {
            native = playPooled(track, element, timing)
            /**
             * Others can only join where its keyframes can be set: not
             * before Chrome 84.
             */
            if (key && (native.effect as KeyframeEffect).setKeyframes) {
                last || queueMicrotask(() => (last = undefined))
                last = [this, element, key, native, played!]
            }
        }

        /**
         * Its generator is only made if it's read or interrupted.
         */
        const { duration, iterations } = timing[0] as any
        track.calculatedDuration_ = track.resolvedDuration_ = duration
        track.totalDuration_ = duration * iterations
        track.isReady_ = true
        this.onTrackReady(track)
        syncNative(this, native)
    }

    /**
     * Run the clock again, for values that move to the main thread.
     */
    get js() {
        return this.isOffloaded_ ? this.driver_ : undefined
    }

    tick(timestamp: number): AnimationState<any> {
        if (this.startTime === null) return undefined as any

        anchor(this, timestamp)

        const {
            playbackSpeed_: speed,
            holdTime_: holdTime,
            totalDuration_: totalDuration,
            tracks,
        } = this

        if (speed) {
            this.startTime = Math.min(
                this.startTime,
                speed > 0 ? timestamp : timestamp - totalDuration / speed
            )
        }

        this.updateTime(timestamp)

        const clockTime = this.currentTime_
        const isForwards = speed >= 0
        const isUnheld = holdTime === null
        const isFinished = this.state === "finished" && isUnheld
        const isRunning = this.state === "running" && isUnheld
        const currentSpan = span(this)
        let numActive = this.numPending_
        let numOff = 0
        let hasTime = false

        for (let i = 0; i < tracks.length; i++) {
            const track = tracks[i]
            if (track.isDone_ || track.isStopped_ || !track.isReady_) continue

            const { options } = track
            const delay = options.delay || 0
            const trackDuration = track.totalDuration_

            const timeWithoutDelay =
                timeOf(this, track, clockTime, currentSpan) -
                (isForwards ? delay : -delay)
            const isInDelayPhase = isForwards
                ? timeWithoutDelay < 0
                : timeWithoutDelay > trackDuration
            const t = isFinished ? trackDuration : Math.max(timeWithoutDelay, 0)

            /**
             * The shared animation reports its first value's time. It's set before
             * any value updates, so a seek from an update stands.
             */
            if (!hasTime) {
                hasTime = true
                this.currentTime_ = t
            }

            /**
             * WAAPI plays it, and finishes it.
             */
            if (
                track.native_ ||
                (!isFinished && !this.isCancelling_ && track.isAccelerated_())
            ) {
                numActive++
                numOff++
                continue
            }

            /**
             * A value waiting out its delay holds its first keyframe. Once
             * it's there, nothing changes until the delay ends, unless an
             * onUpdate or a passive effect wants every frame.
             */
            if (
                isInDelayPhase &&
                !isFinished &&
                (track.value as any).get?.() === options.keyframes[0] &&
                !track.plan_.transition_.onUpdate &&
                !(track.value as any).passiveEffect
            ) {
                numActive++
                continue
            }

            track.generator || initTrack(track)
            const state = generateTrack(track, t, isInDelayPhase)
            let { value } = state
            const done =
                !isInDelayPhase &&
                (isForwards
                    ? track.calculatedDuration_ < Infinity
                        ? t >= trackDuration
                        : state.done
                    : t <= 0)

            const isTrackFinished = isFinished || (isRunning && done)

            if (isTrackFinished && options.type !== inertia) {
                value = endTrack(track)
            }

            track.update_(value)

            if (isTrackFinished) {
                finishTrack(track)
            } else {
                numActive++
            }
        }

        if (this.numOut_) {
            this.tracks = tracks.filter((track) => !track.isStopped_)
            this.numOut_ = 0
        }

        this.isOffloaded_ = numActive > 0 && numActive === numOff
        if (!numActive && (isRunning || isFinished)) this.finish()

        return undefined as any
    }

    finish() {
        teardown(this, "finished")
        check(this)
    }

    protected stopAnimation() {
        /**
         * Values not yet set this frame are caught up to now.
         */
        for (const track of this.tracks) {
            track.isStopped_ || leave(this, track)
        }

        this.isStopped_ = true
        endValues(this)
        if (this.state !== "idle") {
            teardown(this)
            fire(this, "onStop")
        }
        leaveGroups(this)
    }
}

/**
 * This animation's time, including delay, at a timestamp.
 */
function at(anim: MultiValueAnimation, timestamp: number) {
    return (
        anim.holdTime_ ??
        Math.round(
            (timestamp - anim.startTime!) * anim.playbackSpeed_ * 10000
        ) / 10000
    )
}

/**
 * Call a lifecycle callback of each value still in the animation.
 */
export function fire(
    anim: MultiValueAnimation,
    key: "onPlay" | "onStop" | "onCancel"
) {
    for (const track of anim.tracks) {
        track.isStopped_ || track.options[key]?.()
    }
}

type Timing = [KeyframeAnimationOptions, string[] | undefined]

/**
 * The WAAPI animation values last started in this task, for others to
 * join: [animation, element, key, native, its keyframes].
 */
let last:
    | [
          MultiValueAnimation,
          Element,
          string,
          Animation,
          PropertyIndexedKeyframes
      ]
    | undefined
let played: PropertyIndexedKeyframes | undefined

/**
 * What values must share to play in one WAAPI animation, or "" if it
 * plays alone, as it starts at once: one the compositor can't run, which
 * would hold the others on the main thread, one with keyframe offsets or
 * easings, or one on a pseudo-element.
 */
const poolKey = (
    { name, plan_: plan, options: { delay, times, keyframes } }: ValueTrack,
    [timing, easing]: Timing
) =>
    (name !== "transform" && name !== "opacity") ||
    timing.pseudoElement ||
    easing ||
    times
        ? ""
        : [
              timing.duration,
              timing.easing,
              timing.iterations,
              timing.direction,
              delay,
              /**
               * Keyframe counts that differ would be spaced by the
               * browser over both, and a scroll timeline flattens the
               * easing of only some values.
               */
              keyframes.length,
              plan.base_.allowFlatten,
          ] + ""

/**
 * Shared values can replay or follow a timeline after watch() detaches.
 * Keep their count off the browser animation across those transitions.
 */
const shares = new WeakMap<Animation, number>()

/**
 * Make the WAAPI animation of a track.
 */
function playPooled(
    track: ValueTrack,
    element: Element,
    [timing, easing]: Timing
) {
    const { name, keyframes, times, delay } = track.options
    const frames: PropertyIndexedKeyframes = (played = {
        [name!]: keyframes as any,
    })
    if (times) frames.offset = times
    if (easing) frames.easing = easing

    const native = animateStyle(element, frames, { ...timing, delay })
    watch((track.native_ = native), track)
    return native
}

/**
 * Start a WAAPI animation from the animation's start time and state.
 */
export function syncNative(anim: MultiValueAnimation, native: Animation) {
    if (anim.isCancelled_) return native.cancel()
    if (anim.startTime === null) return
    if (anim.state === "paused") {
        native.pause()
        native.currentTime = anim.holdTime_ ?? 0
    } else {
        native.startTime = anchor(anim, time.now())

        /**
         * At a speed of 0 it's running, but held. A start time alone
         * would leave it at 0.
         */
        anim.holdTime_ === null || (native.currentTime = anim.holdTime_)
    }
}

/**
 * A start time that was given is kept. One the animation picked may
 * have been long ago by the time its keyframes resolve, or its first
 * frame renders, so it starts from then instead. That's decided once,
 * by whichever of WAAPI and the first tick needs it first, so the
 * values WAAPI plays and the clock run from the same time.
 */
function anchor(anim: MultiValueAnimation, now: number) {
    if (anim.startTime === anim.pendingStartTime_) {
        anim.startTime = resolveStartTime(anim.startTime!, now)
    }
    anim.pendingStartTime_ = undefined
    return anim.startTime
}

/**
 * Apply a control to the tracks on WAAPI. Those on a scroll timeline
 * follow it, so only a cancel reaches them.
 */
export function natives(
    anim: MultiValueAnimation,
    control: (native: Animation, track: ValueTrack) => void,
    all?: boolean
) {
    for (const track of anim.tracks) {
        const { native_: native } = track
        native &&
            !track.isStopped_ &&
            (all || !track.isScrolling_) &&
            control(native, track)
    }
}

/**
 * Set a track's value to where it is now, and its velocity per second,
 * which is none while it's held.
 */
function setNow(track: ValueTrack, sample: (timestamp: number) => any) {
    const now = time.now()
    const { state, playbackSpeed_: playbackSpeed } = track.parent_
    const current = sample(now)
    track.value.setWithVelocity(
        state === "running" && playbackSpeed
            ? sample(now - sampleDelta)
            : current,
        current,
        sampleDelta
    )
    return current
}

/**
 * A track's value at a timestamp, from the animation's time.
 */
const valueAt = (track: ValueTrack, timestamp: number) =>
    track.sampleTime_(track.at_(timestamp), false, true)

/**
 * A track's time, delay included, at a time of the clock. Following a
 * timeline from JS, the clock runs over the longest value, and each
 * value spans the timeline, as an animation of its own would.
 */
function timeOf(
    anim: MultiValueAnimation,
    { calculatedDuration_: calculatedDuration, options }: ValueTrack,
    clockTime: number,
    currentSpan = span(anim)
) {
    return currentSpan
        ? (clockTime * (calculatedDuration + (options.delay || 0))) /
              currentSpan
        : clockTime
}

/**
 * The time the clock runs over while it follows a timeline from JS.
 */
function span(anim: MultiValueAnimation) {
    return anim.unfollow_ && secondsToMilliseconds(anim.iterationDuration)
}

/**
 * Take a track off WAAPI, leaving its value, with velocity, and the
 * style where it was.
 */
function release(anim: MultiValueAnimation, track: ValueTrack) {
    const native = track.native_!
    const isPseudo = (track.options as any).pseudoElement
    track.native_ = undefined
    watch(native, track, false)
    if (last?.[3] === native) last = undefined

    /**
     * Values it shares the WAAPI animation with play on without it.
     */
    const remaining = (shares.get(native) || 1) - 1
    const isShared = remaining > 0
    if (isShared) shares.set(native, remaining)
    isShared &&
        (native.effect as KeyframeEffect).setKeyframes(
            (native.effect as KeyframeEffect)
                .getKeyframes()
                .map(({ [track.name]: _, ...keyframe }) => keyframe)
        )

    if (!track.isDone_ && anim.startTime !== null) {
        const current = setNow(track, (timestamp) => valueAt(track, timestamp))
        isPseudo || commit(track, current)
    }

    isPseudo || isShared || native.cancel()
}

/**
 * The shared animation is finished once every value still in it is.
 * Its promise resolves then, unless a value was stopped, as with a
 * group of animations.
 */
function check(anim: MultiValueAnimation) {
    if (anim.numDone < anim.tracks.length - anim.numOut_) return
    /**
     * WAAPI finished its last values before the animation's next frame.
     */
    if (anim.startTime !== null) {
        anim.currentTime_ = anim.playbackSpeed_ < 0 ? 0 : anim.totalDuration_
        teardown(anim, "finished")
    }
    anim.isInterrupted_ || anim.notifyFinished_()
}

/**
 * Start, or resume, the clock.
 */
export function run(anim: MultiValueAnimation) {
    const { driver = frameloopDriver, startTime } = anim.options

    if (!anim.driver_) {
        anim.driver_ = driver((timestamp) => {
            anim.tick(timestamp)
            anim.isOffloaded_ && anim.driver_?.stop()
        })
    }

    fire(anim, "onPlay")

    const now = anim.driver_.now()

    if (anim.state === "finished") {
        anim.updateFinished_()
        anim.startTime =
            now + (anim.playbackSpeed_ < 0 ? anim.calculatedDuration_ : 0)
    } else if (anim.holdTime_ !== null) {
        anim.startTime = now - anim.holdTime_ / (anim.playbackSpeed_ || 1)
    } else if (!anim.startTime) {
        anim.startTime = startTime ?? (anim.pendingStartTime_ = now)
    }

    anim.holdTime_ = null

    /**
     * Set playState to running only after we've used it in
     * the previous logic.
     */
    anim.state = "running"

    anim.driver_.start()
}

/**
 * Hold the clock where it is.
 */
export function hold(anim: MultiValueAnimation) {
    anim.state = "paused"
    anim.updateTime(time.now())
    anim.holdTime_ = anim.currentTime_
}

/**
 * The transform groups of its values follow a change to its playback,
 * which a seek may need them to rebuild for. Played, values that left
 * their group join it again.
 */
export function regroup(
    anim: MultiValueAnimation,
    isSeek?: boolean,
    isPlay?: boolean
) {
    for (const track of anim.tracks) {
        const { group_: group } = track
        if (
            !track.composition ||
            !track.isReady_ ||
            track.isStopped_ ||
            track.isDone_ ||
            track.scrollTimeline_
        ) {
            continue
        }
        isPlay
            ? joinTrack(track)
            : group && !group.isJS_ && group.schedule_(false, isSeek)
    }
}

/**
 * Stopped or cancelled, its values are no longer animating.
 */
function endValue(track: ValueTrack) {
    const { value } = track
    value.animation === track && (value.animation = undefined)
}

export function endValues(anim: MultiValueAnimation) {
    anim.tracks.forEach(endValue)
}

export function leaveGroups(anim: MultiValueAnimation) {
    for (const track of anim.tracks) track.group_?.release_(track)
}

export function teardown(
    anim: MultiValueAnimation,
    nextState: AnimationPlayState = "idle"
) {
    anim.state = nextState
    anim.driver_?.stop()
    anim.driver_ = undefined
    anim.startTime = anim.holdTime_ = null
}

/**
 * Take a track off WAAPI, or the compositor, or catch it up, so its
 * value is where it was stopped.
 */
function leave(anim: MultiValueAnimation, track: ValueTrack) {
    track.pooled_ && forgetLayer(track)
    if (track.native_) {
        release(anim, track)
    } else if (track.isAccelerated_()) {
        track.sync_()
    } else {
        const now = time.now()
        if (
            track.isReady_ &&
            !track.isDone_ &&
            anim.startTime !== null &&
            track.value.updatedAt !== now
        ) {
            /**
             * Marked as updated now, the value keeps its sample from the
             * previous frame, so the velocity an interrupting animation
             * inherits is measured from there, not from the part of a
             * frame since.
             */
            track.value.updatedAt = now
            track.update_(valueAt(track, now))
        }
    }
}

/**
 * A track stopped by another animation of its value. It's sampled
 * now, so the value and its velocity are current.
 */
function removeTrack(anim: MultiValueAnimation, track: ValueTrack) {
    leave(anim, track)
    track.group_?.release_(track)

    if (!track.isReady_) anim.numPending_--
    if (track.isDone_) {
        track.isDone_ = false
        anim.numDone--
    }

    anim.isInterrupted_ = true
    anim.numOut_++

    if (anim.numOut_ === anim.tracks.length) teardown(anim)
}

/**
 * A pooled WAAPI animation's finish: set its value and style to the end,
 * as the animation's fill is removed.
 */
function onNativeFinish(this: Animation) {
    const tracks: ValueTrack[] = (this as any).tracks
    watch(this)
    if (!(tracks[0].options as any).pseudoElement) {
        for (const track of tracks) {
            const keyframe = endTrack(track)
            track.update_(keyframe)
            commit(track, keyframe)
        }
        this.cancel()
    }
    /**
     * Not one that another's completion has since stopped.
     */
    tracks.forEach((track) => track.isStopped_ || finishTrack(track))
}

/**
 * Write a value as its element's inline style, unless the element has
 * unmounted since.
 */
const commit = (track: ValueTrack, value: AnyResolvedKeyframe) => {
    const element = track.value.owner!.current as HTMLElement | null
    element && setStyle(element, track.name, value)
}

/**
 * A pooled WAAPI animation points at the tracks it plays only while they
 * can finish with it: watch(native, track) adds one, watch(native, track,
 * false) takes one out and watch(native) all of them. WebKit never
 * collects an animation once it has run, nor anything it references
 * (#4034), so it's left pointing at nothing.
 */
export function watch(native: Animation, track?: ValueTrack, isOn = true) {
    let tracks: ValueTrack[] = (native as any).tracks || []
    for (const other of track ? [track] : tracks) {
        other.pooled_ && setCompositorLayer(other, !!track && isOn)
    }
    tracks = track
        ? tracks.filter((other) => other !== track).concat(isOn ? track : [])
        : []
    ;(native as any).tracks = tracks.length ? tracks : undefined
    native.onfinish = tracks.length ? onNativeFinish : null
}
