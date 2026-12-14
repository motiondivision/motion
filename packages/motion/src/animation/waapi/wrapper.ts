import { noop } from "../../utils/noop"
import {
    millisecondsToSeconds,
    secondsToMilliseconds,
} from "../../utils/time-conversion"
import type {
    AnimationPlayState,
    AnimationPlaybackControlsWithThen,
} from "../types"
import { inspectAnimation } from "./inspect"
import { supportsScrollTimeline } from "./supports"

export interface TimelineAttachment {
    /** A native timeline (such as ScrollTimeline) to play on, if usable. */
    timeline?: AnimationTimeline
    /** Called with each WAAPI animation once it plays on `timeline`. */
    onAttach?: (animation: Animation) => void
    /** Drives the animation's `time` from JS. Returns a detach function. */
    observe: (animation: AnimationPlaybackControlsWithThen) => VoidFunction
}

/**
 * One WAAPI animation and what's needed to commit its end state.
 */
export interface WaapiItem {
    animation_: Animation
    options_?: any
    keyframes_?: any[]
    /** Finished (or taken over by another animation). */
    isDone_?: boolean
    /** Taken over by another animation: never plays again. */
    isStopped_?: boolean
}

const release = (item: WaapiItem) => {
    item.animation_.onfinish = null
}

/**
 * Playback controls over WAAPI animations that play together (one, unless
 * started by mini `animate()`). Wraps a running animation without
 * restarting it.
 */
export class NativeAnimationWrapper<_T = any>
    implements AnimationPlaybackControlsWithThen
{
    items_: WaapiItem[]
    finished!: Promise<void>
    resolve_!: VoidFunction
    isDone_?: boolean
    isStopped_?: boolean
    isAttached_?: boolean;
    [key: string]: any

    constructor(animation?: Animation) {
        this.items_ = []
        this.renew_()
        if (animation) {
            this.items_.push({ animation_: animation })
            this.listen_()
            process.env.NODE_ENV !== "production" && inspectAnimation(this, {})
        }
    }

    renew_() {
        this.isDone_ = false
        this.finished = new Promise((resolve) => (this.resolve_ = resolve))
    }

    /**
     * WebKit keeps a WAAPI animation and everything its handlers reference,
     * so finish handlers only exist while the animations can finish.
     */
    listen_() {
        if (this.isAttached_) return
        for (const item of this.items_) {
            if (item.isStopped_) continue
            item.isDone_ = false
            item.animation_.onfinish = () => {
                release(item)
                item.isDone_ = true
                this.commit_(item)
                if (this.items_.every((i) => i.isDone_)) {
                    this.isDone_ = true
                    this.resolve_()
                }
            }
        }
    }

    commit_(_item: WaapiItem) {}

    each_(callback: (animation: Animation) => void) {
        for (const item of this.items_) {
            item.isStopped_ || callback(item.animation_)
        }
    }

    get first_() {
        return this.items_[0].animation_
    }

    /**
     * The longest iteration of the animations, with or without delay.
     */
    max_(withDelay?: boolean) {
        let max = 0
        for (const { animation_ } of this.items_) {
            const { duration, delay = 0 }: Partial<ComputedEffectTiming> =
                animation_.effect?.getComputedTiming() || {}
            max = Math.max(
                max,
                (Number(duration) || 0) + (withDelay ? delay : 0)
            )
        }
        return millisecondsToSeconds(max)
    }

    /**
     * Seconds of one iteration, without the delay.
     */
    get duration() {
        return this.max_()
    }

    /**
     * Seconds of one iteration, delay included.
     */
    get iterationDuration() {
        return this.max_(true)
    }

    get time() {
        return millisecondsToSeconds(Number(this.first_.currentTime) || 0)
    }

    set time(time: number) {
        if (this.isDone_) {
            this.renew_()
            this.listen_()
        }
        this.each_((a) => (a.currentTime = secondsToMilliseconds(time)))
    }

    get speed() {
        return this.first_.playbackRate
    }

    set speed(speed: number) {
        this.each_((a) => (a.playbackRate = speed))
    }

    get startTime() {
        return this.first_.startTime as number | null
    }

    get state(): AnimationPlayState {
        return this.isStopped_
            ? "idle"
            : this.isDone_
            ? "finished"
            : this.first_.playState
    }

    then(onResolve: VoidFunction, onReject?: VoidFunction) {
        return this.finished.then(onResolve, onReject)
    }

    play() {
        if (this.isStopped_) return
        if (this.isDone_) this.renew_()
        this.listen_()
        this.each_((a) => a.play())
    }

    pause() {
        this.each_((a) => {
            // Held now, not when the browser gets to the pause.
            const t = a.currentTime
            a.pause()
            t === null || (a.currentTime = t)
        })
    }

    complete() {
        if (this.isStopped_ || this.isDone_) return
        this.listen_()
        this.each_((a) => {
            try {
                a.finish()
            } catch (e) {
                // An infinite animation can't finish: it ends as if it did.
                ;(a.onfinish as any)?.()
            }
        })
    }

    cancel() {
        this.items_.forEach(release)
        this.each_((a) => a.cancel())
    }

    /**
     * Ends the animations where they are now: current values are written
     * to style. They can't be played again.
     */
    stop() {
        if (this.isStopped_) return
        this.each_((a) => {
            try {
                a.playState === "idle" || a.commitStyles()
            } catch (e) {
                // Removed or unrendered elements can't take styles.
            }
        })
        this.isStopped_ = true
        this.cancel()
    }

    attachTimeline({
        timeline,
        onAttach,
        observe,
    }: TimelineAttachment): VoidFunction {
        this.isAttached_ = true
        /**
         * Without an easing or type of their own, animations follow the
         * timeline linearly, as they do on the main thread.
         */
        this.items_.forEach((item) => {
            const o = item.options_
            release(item)
            o &&
                (o.allowFlatten ?? !(o.type || o.ease)) &&
                item.animation_.effect?.updateTiming({ easing: "linear" })
        })
        if (timeline && supportsScrollTimeline()) {
            this.each_((a) => {
                a.timeline = timeline
                onAttach?.(a)
            })
            return noop
        }
        return observe(this)
    }
}
