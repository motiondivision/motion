import type { AnimationPlaybackControls } from "../animation/types"
import { time } from "../frame/time"
import { warnOnce } from "../utils/errors"
import { SubscriptionManager } from "../utils/subscription-manager"

export interface MotionValueEventCallbacks<V> {
    change: (latest: V) => void
    animationStart: () => void
    animationComplete: () => void
    animationCancel: () => void
    destroy: () => void
}

export type MotionValueEvent = keyof MotionValueEventCallbacks<any>

export type StartAnimation = (
    onComplete: VoidFunction
) => AnimationPlaybackControls

export type PassiveEffect<V> = (v: V, set: (v: V) => void) => void

export interface MotionValueOptions {
    /** The object (usually a visual element) this value renders to. */
    owner?: MotionValueOwner
}

export interface MotionValueOwner {
    current: unknown
    getProps(): { onUpdate?: unknown; [key: string]: any }
}

/**
 * Velocity is measured over at most this many ms, and is 0 once the value
 * hasn't changed for longer.
 */
const MAX_VELOCITY_DELTA = 30

/**
 * Values read with `get()` while a derived value computes.
 */
let collector: Set<MotionValue> | undefined

/**
 * Runs `compute` and adds every motion value it reads to `found`.
 */
export const collectValues = <T>(
    found: Set<MotionValue>,
    compute: () => T
): T => {
    const prev = collector
    collector = found
    try {
        return compute()
    } finally {
        collector = prev
    }
}

export class MotionValue<V = any> {
    /** The latest state. */
    current!: V

    /** The state before the last change, `undefined` until one. */
    prev: V | undefined

    /** The object this value renders to (read and written by Motion+). */
    owner?: MotionValueOwner

    /** The animation started with `start()`, while it runs. */
    animation?: AnimationPlaybackControls

    /**
     * Whether velocity can be measured: `null` until the value holds
     * something other than `undefined`.
     */
    canTrackVelocity: boolean | null = null

    /**
     * The first `change` subscriber. A SubscriptionManager is created only
     * for a second one.
     */
    changeSubscriber?: (latest: V) => void

    /** Subscribers per event, created on demand. */
    events?: { [K in MotionValueEvent]?: SubscriptionManager }

    /** Whether an animation was ever started on it. */
    hasAnimated = false

    /** When the value last changed (`time.now()`). */
    updatedAt = NaN

    /** NaN without a previous frame (new or jumped value). */
    prevUpdatedAt_ = NaN
    prevFrameValue_?: V
    passiveEffect_?: PassiveEffect<V>
    stopPassiveEffect_?: VoidFunction
    setter_?: (v: V) => void
    done_?: VoidFunction

    constructor(init: V, options?: MotionValueOptions) {
        this.update_(init)
        this.owner = options?.owner
    }

    update_(v: V) {
        const now = time.now()
        const prev = this.current
        // The first change in a new frame keeps the last frame's value for
        // velocity, so several sets in one frame count as one change.
        if (this.updatedAt !== now) {
            this.prevFrameValue_ = prev
            this.prevUpdatedAt_ = this.updatedAt
        }
        this.current = v
        this.updatedAt = now
        if (this.canTrackVelocity === null && v !== undefined) {
            this.canTrackVelocity = !isNaN(parseFloat(v as any))
        }
        if (v !== prev) {
            this.prev = prev
            this.dirty()
        }
    }

    on<E extends MotionValueEvent>(
        event: E,
        callback: MotionValueEventCallbacks<V>[E]
    ): VoidFunction {
        const events = (this.events ||= {})
        if (event === "change" && !events.change && !this.changeSubscriber) {
            this.changeSubscriber = callback as any
        } else {
            const manager = (events[event] ||= new SubscriptionManager())
            if (event === "change" && this.changeSubscriber) {
                manager.add(this.changeSubscriber)
                this.changeSubscriber = undefined
            }
            manager.add(callback)
        }

        return () => {
            if (event === "change" && this.changeSubscriber === callback) {
                this.changeSubscriber = undefined
            } else {
                events[event]!.remove(callback)
            }
            // A value nothing listens to any more stops animating, unless
            // something subscribes again in the same task (before the
            // next frame renders it). A microtask keeps the frame loop out
            // of motionValue-only bundles.
            event === "change" &&
                this.animation &&
                queueMicrotask(() => {
                    this.changeSubscriber ||
                        events.change?.getSize() ||
                        this.stop()
                })
        }
    }

    notify_(event: Exclude<MotionValueEvent, "change">) {
        this.events?.[event]?.notify()
    }

    /**
     * Notifies `change` subscribers with the current state.
     */
    dirty() {
        const callback = this.changeSubscriber
        callback
            ? callback(this.current)
            : this.events?.change?.notify(this.current)
    }

    /**
     * Routes every `set()` through `passiveEffect(v, set)`, where `set`
     * updates the value. `stop()`/`jump()` call `stopPassiveEffect`.
     */
    attach(passiveEffect: PassiveEffect<V>, stopPassiveEffect: VoidFunction) {
        this.passiveEffect_ = passiveEffect
        this.stopPassiveEffect_ = stopPassiveEffect
        this.setter_ = (v) => this.update_(v)
    }

    /**
     * @deprecated Use `value.on("change", callback)`.
     */
    onChange(callback: (latest: V) => void): VoidFunction {
        if (process.env.NODE_ENV !== "production") {
            warnOnce(
                false,
                `value.onChange(callback) is deprecated. Switch to value.on("change", callback).`
            )
        }
        return this.on("change", callback)
    }

    getPrevious(): V | undefined {
        return this.prev
    }

    get(): V {
        collector?.add(this)
        return this.current
    }

    set(v: V) {
        this.passiveEffect_
            ? this.passiveEffect_(v, this.setter_!)
            : this.update_(v)
    }

    /**
     * Sets the value with an explicit previous value and the ms between
     * them, which determine the velocity.
     */
    setWithVelocity(prev: V, current: V, delta: number) {
        this.set(current)
        this.prevFrameValue_ = prev
        this.prevUpdatedAt_ = this.updatedAt - delta
    }

    /**
     * Sets the value with zero velocity, ending any animation (unless
     * `endAnimation` is false) and bypassing an attached effect.
     */
    jump(v: V, endAnimation = true) {
        endAnimation ? this.stop() : this.stopPassiveEffect_?.()
        this.update_(v)
        this.prevUpdatedAt_ = NaN
    }

    /**
     * Velocity in units per second, measured from the value of the previous
     * frame. 0 for values that aren't numbers or unit strings.
     */
    getVelocity(): number {
        const delta = Math.min(
            this.updatedAt - this.prevUpdatedAt_,
            MAX_VELOCITY_DELTA
        )
        // No previous frame (new or jumped value): delta is NaN.
        return !this.canTrackVelocity ||
            time.now() - this.updatedAt > MAX_VELOCITY_DELTA ||
            !delta
            ? 0
            : ((parseFloat(this.current as any) -
                  parseFloat(this.prevFrameValue_ as any)) *
                  1000) /
                  delta
    }

    /**
     * Stops the current animation and starts the one `startAnimation`
     * returns. It must call `onComplete` when it finishes. Resolves then.
     */
    start(startAnimation: StartAnimation): Promise<void> {
        this.stop()
        this.hasAnimated = true
        return new Promise<void>((resolve) => {
            const done = () => {
                // A stopped or replaced animation completes silently.
                if (this.done_ === done) {
                    this.done_ = this.animation = undefined
                    this.notify_("animationComplete")
                }
                resolve()
            }
            this.done_ = done
            this.notify_("animationStart")
            const animation = startAnimation(done)
            if (this.done_ === done) this.animation = animation
        })
    }

    isAnimating(): boolean {
        return !!this.animation
    }

    /**
     * Stops the current animation where it is.
     */
    stop() {
        const animation = this.animation
        if (animation) {
            this.done_ = this.animation = undefined
            animation.stop()
            this.notify_("animationCancel")
        }
        this.stopPassiveEffect_?.()
    }

    /**
     * Notifies `destroy` subscribers, then removes every subscriber and
     * stops any animation.
     */
    destroy() {
        this.notify_("destroy")
        this.clearListeners()
        this.stop()
    }

    /**
     * Removes every subscriber.
     */
    clearListeners() {
        this.changeSubscriber = undefined
        for (const event in this.events) {
            this.events[event as MotionValueEvent]!.clear()
        }
    }

    /**
     * Public state only, as private fields are renamed in builds.
     */
    toJSON() {
        const { canTrackVelocity, hasAnimated, current, updatedAt, prev } =
            this
        return { canTrackVelocity, hasAnimated, current, updatedAt, prev }
    }
}

export const motionValue = <V>(init: V, options?: MotionValueOptions) =>
    new MotionValue<V>(init, options)

export const isMotionValue = (value: any): value is MotionValue =>
    !!value?.getVelocity
