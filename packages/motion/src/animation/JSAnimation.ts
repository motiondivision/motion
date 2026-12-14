import { MotionGlobalConfig } from "../config"
import { frame } from "../frame/index"
import { time } from "../frame/time"
import type { FrameData } from "../frame/types"
import { inertia } from "../generators/inertia"
import { blend, keyframes as tween, type Blend } from "../generators/keyframes"
import { spring } from "../generators/spring"
import { calcGeneratorDuration } from "../generators/utils"
import { interpolate } from "../mix/interpolate"
import { clamp } from "../utils/clamp"
import { invariant } from "../utils/errors"
import {
    millisecondsToSeconds,
    secondsToMilliseconds,
} from "../utils/time-conversion"
import {
    getFinished,
    renew,
    settle,
    type Finishable,
} from "./controls/finished"
import { reportStart } from "./controls/inspect"
import type { MotionValue } from "../value/index"
import type {
    AnimationGeneratorType,
    AnimationPlaybackControlsWithThen,
    AnimationPlayState,
    AnimationState,
    Driver,
    GeneratorFactory,
    KeyframeGenerator,
    ValueAnimationOptions,
} from "./types"

const generators: { [type: string]: GeneratorFactory } = {
    decay: inertia,
    inertia,
    tween,
    keyframes: tween,
    spring,
}

/**
 * The generator factory for a `type`: a name, a factory, or the default
 * tween.
 */
export const getGenerator = (type?: AnimationGeneratorType): GeneratorFactory =>
    typeof type === "function" ? type : generators[type as string] || tween

/**
 * Animations on the frame loop tick from one update callback, in the
 * order they started.
 */
const ticking = /* @__PURE__ */ new Set<JSAnimation>()

/**
 * Started while the update step runs: they tick from its next run, by
 * the id of the run they were started in.
 */
const waiting = /* @__PURE__ */ new Map<JSAnimation, number>()

const tickAll = ({ timestamp }: FrameData) => {
    if (waiting.size) {
        const run = frame.update.run_!
        waiting.forEach((started, animation) => {
            if (started < run) {
                ticking.add(animation)
                waiting.delete(animation)
            }
        })
    }
    for (const animation of ticking) {
        try {
            animation.tick_(timestamp)
        } catch (error) {
            // Report without stopping the other animations.
            queueMicrotask(() => {
                throw error
            })
        }
    }
}

/**
 * Runs an animation on the frame loop's update step.
 */
const frameloopDriver = (animation: JSAnimation): ReturnType<Driver> => ({
    start: () => {
        const run = frame.update.run_
        run ? waiting.set(animation, run) : ticking.add(animation)
        frame.update(tickAll, true)
    },
    stop: () => {
        ticking.delete(animation)
        waiting.delete(animation)
        ticking.size || waiting.size || frame.update.cancel(tickAll)
    },
    now: time.now,
})

/**
 * Sets the value an animation drives, if it changed (a value held in a
 * delay isn't set again every frame).
 */
export const setValue = (value: MotionValue | undefined, v: any) =>
    value && v !== value.current && value.set(v)

/**
 * The state that blended frames return (nothing reads it).
 */
const tickState: AnimationState<any> = { done: false, value: 0 }

/**
 * When an animation's first frame comes later than this (ms) after it was
 * started, it starts from that frame instead of jumping ahead.
 */
const maxStartDelay = 40

/**
 * Animates one value on the main thread. Options are in milliseconds.
 * `time` counts from the start of the animation, delay included.
 */
export class JSAnimation<T = any>
    implements AnimationPlaybackControlsWithThen, Finishable
{
    state: AnimationPlayState = "idle"
    startTime: number | null = null

    options_: ValueAnimationOptions<T>
    finished_?: Promise<void>
    resolve_?: VoidFunction
    settled_?: boolean

    generator_!: KeyframeGenerator<any>
    mirrored_?: KeyframeGenerator<any>
    /** Maps generator output (0-100) to non-numeric keyframes */
    mapOutput_?: (v: number) => any
    /** The value shown at the end, if the generator doesn't decide it */
    final_: any
    /** One iteration, in ms (Infinity if it can't be calculated) */
    duration_!: number
    /** Every iteration and repeat delay, in ms, without the delay */
    total_!: number
    delay_!: number
    /** Options read every frame, copied from `options_` */
    repeat_?: number
    repeatType_?: string
    repeatDelay_!: number
    onUpdate_?: (v: any) => void
    value_?: MotionValue

    driver_?: ReturnType<Driver>
    /** Time held while paused or before playing, in ms */
    hold_: number | null = null
    current_ = 0
    speed_ = 1
    /** Whether `startTime` may move to the first frame */
    snap_?: boolean
    stopped_?: boolean
    /** The timestamp of the last frame the driver rendered */
    tickAt_ = NaN

    constructor(options: ValueAnimationOptions<T>) {
        this.options_ = options
        this.init_()
        process.env.NODE_ENV !== "production" && reportStart(this, options)
        options.autoplay === false ? this.pause() : this.play()
    }

    init_() {
        const {
            type,
            keyframes,
            repeat = 0,
            repeatDelay = 0,
            repeatType,
            velocity = 0,
            finalKeyframe,
            delay,
        } = this.options_ as ValueAnimationOptions<any>
        this.delay_ = (delay as number) || 0
        this.repeat_ = repeat
        this.repeatType_ = repeatType
        this.repeatDelay_ = repeatDelay
        this.onUpdate_ = this.options_.onUpdate
        this.value_ = this.options_.value_
        const factory = getGenerator(type)
        let values: any[] = keyframes
        this.mapOutput_ = undefined

        if (factory !== tween && typeof values[0] !== "number") {
            if (process.env.NODE_ENV !== "production") {
                invariant(
                    values.length < 3,
                    `Only two keyframes currently supported with spring and inertia animations. Trying to animate ${values}.`,
                    "spring-two-frames"
                )
            }
            this.mapOutput_ = interpolate([0, 100], values, {
                clamp: false,
                mixer: this.options_.mixer as any,
            })
            values = [0, 100]
        }

        // Generators only read their options, so they can share ours.
        const generator = (this.generator_ = factory(
            values === keyframes
                ? this.options_
                : { ...this.options_, keyframes: values }
        ))
        this.mirrored_ =
            repeatType === "mirror"
                ? factory({
                      ...this.options_,
                      keyframes: [...values].reverse(),
                      velocity: -velocity,
                  })
                : undefined

        const duration = (this.duration_ =
            generator.calculatedDuration ?? calcGeneratorDuration(generator))
        this.total_ = (duration + repeatDelay) * (repeat + 1) - repeatDelay
        this.final_ =
            factory === inertia
                ? undefined
                : finalKeyframe ??
                  keyframes[
                      repeat & 1 && repeatType && repeatType !== "loop"
                          ? 0
                          : keyframes.length - 1
                  ]
    }

    /**
     * Renders the animation at `timestamp` (from the driver), or at the
     * animation time `timestamp` when sampling.
     */
    tick_(timestamp: number, sample?: boolean): AnimationState<any> {
        const {
            delay_: delay,
            duration_: duration,
            total_: total,
            speed_: speed,
        } = this
        const {
            repeat_: repeat,
            repeatType_: repeatType,
            repeatDelay_: repeatDelay,
            onUpdate_: onUpdate,
        } = this
        let t: number
        // Held (paused), it shows the generator's value without finishing.
        const isHeld = !sample && this.hold_ !== null

        if (sample) {
            t = timestamp
        } else if (isHeld) {
            t = this.hold_!
        } else {
            this.tickAt_ = timestamp
            if (this.snap_) {
                this.snap_ = false
                if (timestamp - this.startTime! > maxStartDelay) {
                    this.startTime = timestamp
                }
            }
            // Played backwards from beyond its end, it starts at the end.
            if (speed < 0) {
                this.startTime = Math.min(
                    this.startTime!,
                    timestamp - (delay + total) / speed
                )
            }
            // Whole milliseconds, as frame timestamps carry float noise.
            t = Math.round(timestamp - this.startTime!) * speed
        }
        this.current_ = t

        const active = t - delay
        let elapsed = clamp(0, total, active)
        let generator = this.generator_

        if (repeat) {
            const span = duration + repeatDelay
            let iteration = Math.floor(elapsed / span)
            let local = elapsed - iteration * span
            // The end of an iteration belongs to it, not to the next one.
            if (!local && iteration) {
                iteration--
                local = span
            }
            local = Math.min(local, duration)
            if (iteration & 1) {
                if (repeatType === "reverse") local = duration - local
                else if (repeatType === "mirror") generator = this.mirrored_!
            }
            elapsed = local
        }

        let state = tickState
        let value: any
        // Frames of two-keyframe tweens blend without a sample function.
        if ((generator as Blend).ease_ && !sample) {
            value = blend(generator as Blend, elapsed / duration)
        } else {
            state = generator.next(elapsed)
            value = this.mapOutput_ ? this.mapOutput_(state.value) : state.value
        }
        const done =
            !isHeld &&
            (speed < 0
                ? active <= 0
                : duration < Infinity
                ? active >= total
                : state.done)
        if (done && speed >= 0 && this.final_ !== undefined) value = this.final_
        // Writing tickState would only box numbers.
        if (state !== tickState) {
            state.value = value
            state.done = done
        }

        setValue(this.value_, value)
        onUpdate?.(value)
        if (done && !sample) this.finish_()
        return state
    }

    /**
     * The current time in ms, read from the driver while running.
     */
    time_(): number {
        const { driver_: driver, startTime } = this
        return (
            this.hold_ ??
            (driver && startTime !== null
                ? (driver.now() - startTime) * this.speed_
                : this.current_)
        )
    }

    teardown_() {
        this.driver_?.stop()
        this.driver_ = undefined
    }

    finish_() {
        this.state = "finished"
        this.teardown_()
        settle(this)
        this.options_.onComplete?.()
    }

    /**
     * Seconds since the delay ended. Set, it counts from the start.
     */
    get time() {
        return millisecondsToSeconds(Math.max(0, this.current_ - this.delay_))
    }

    set time(seconds: number) {
        this.seek_(seconds)
    }

    /**
     * Sets the time (s). Subclasses call this rather than `super.time =`,
     * which engines run slowly.
     */
    seek_(seconds: number) {
        const t = (this.current_ = secondsToMilliseconds(seconds))
        const { driver_: driver, speed_: speed } = this
        this.snap_ = false
        // Held unless running at a speed (paused, finished, or at speed 0).
        if (this.state !== "running" || !driver || !speed) this.hold_ = t
        else {
            this.hold_ = null
            this.startTime = driver.now() - t / speed
        }
    }

    get speed() {
        return this.speed_
    }

    set speed(speed: number) {
        this.setSpeed_(speed)
    }

    setSpeed_(speed: number) {
        const t = this.time_()
        this.speed_ = speed
        this.time = millisecondsToSeconds(t)
    }

    get duration() {
        return millisecondsToSeconds(this.duration_)
    }

    get iterationDuration() {
        return this.duration
    }

    get finished() {
        return getFinished(this)
    }

    then(onResolve: VoidFunction, onReject?: VoidFunction) {
        return this.finished.then(onResolve, onReject)
    }

    play() {
        if (this.stopped_) return
        const { options_: options } = this
        options.onPlay?.()

        let driver = this.driver_
        const isNew = !driver
        if (isNew) {
            driver = this.driver_ = options.driver
                ? options.driver((timestamp) => this.tick_(timestamp))
                : frameloopDriver(this)
        }
        const now = driver!.now()

        if (this.state === "finished" && this.hold_ === null) {
            this.hold_ = this.speed_ < 0 ? this.delay_ + this.total_ : 0
        }
        if (this.hold_ !== null) {
            this.startTime = now - this.hold_ / (this.speed_ || 1)
        } else if (this.startTime === null) {
            // Under manual timing, frames come whenever they're processed.
            this.snap_ =
                options.startTime === undefined &&
                !MotionGlobalConfig.useManualTiming
            this.startTime = options.startTime ?? now
        }
        this.hold_ = null
        this.state = "running"
        renew(this)
        isNew && driver!.start()
    }

    pause() {
        if (this.stopped_) return
        this.hold_ = this.time_()
        this.state = "paused"
    }

    /**
     * Ends the animation where it is now, without `onComplete` (`finished`
     * doesn't resolve). It can't be played again.
     */
    stop() {
        if (this.stopped_) return
        this.stopped_ = true
        const t = this.time_()
        // Stopped in the frame it rendered, it's already where it is.
        if (
            this.state !== "finished" &&
            t !== this.current_ &&
            this.driver_?.now() !== this.tickAt_
        ) {
            this.tick_(t, true)
        }
        this.teardown_()
        this.state = "idle"
        this.options_.onStop?.()
    }

    /**
     * Stops and shows the first keyframe again.
     */
    cancel() {
        this.tick_(0, true)
        this.teardown_()
        this.state = "idle"
        this.startTime = this.hold_ = null
        this.options_.onCancel?.()
    }

    /**
     * Jumps to the end and finishes.
     */
    complete() {
        if (this.stopped_) return
        this.teardown_()
        this.tick_(this.speed_ < 0 ? 0 : this.delay_ + this.total_, true)
        this.finish_()
    }

    /**
     * The state at animation time `t` (ms), which is also rendered.
     */
    sample(t: number) {
        return this.tick_(t, true)
    }

    /**
     * Hands the playhead to a timeline, which observes the animation (and
     * sets its time). Animations that may be flattened become linear
     * tweens first, so they map onto the timeline's progress.
     */
    attachTimeline(timeline: any) {
        if (this.options_.allowFlatten) {
            this.options_ = {
                ...this.options_,
                type: "keyframes",
                ease: "linear",
            }
            this.init_()
        }
        return timeline.observe(this)
    }
}
