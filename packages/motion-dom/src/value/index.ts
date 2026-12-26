import type { ValueLimits } from "./constrain-value"
import {
    EasingFunction,
    SubscriptionManager,
    velocityPerSecond,
    warnOnce,
} from "motion-utils"
import {
    AnimationPlaybackControlsWithThen,
    AnyResolvedKeyframe,
    MotionValueAnimation,
    TransformProperties,
} from "../animation/types"
import { frame } from "../frameloop"
import { time } from "../frameloop/sync-time"

/**
 * @public
 */
export type Subscriber<T> = (v: T) => void

/**
 * @public
 */
export type PassiveEffect<T> = (v: T, safeSetter: (v: T) => void) => void

export type StartAnimation = (
    complete: () => void
) => AnimationPlaybackControlsWithThen | undefined

type StartValueAnimation = (
    complete: () => void
) => MotionValueAnimation | undefined

export interface MotionValueEventCallbacks<V> {
    animationStart: () => void
    animationComplete: () => void
    animationCancel: () => void
    change: (latestValue: V) => void
    destroy: () => void
}

/**
 * Maximum time between the value of two frames, beyond which we
 * assume the velocity has since been 0.
 */
const MAX_VELOCITY_DELTA = 30

const isFloat = (value: any): value is string => {
    return !isNaN(parseFloat(value))
}

interface ResolvedValues {
    [key: string]: AnyResolvedKeyframe
}

export interface Owner {
    current: HTMLElement | unknown
    getProps: () => {
        onUpdate?: (latest: ResolvedValues) => void
        transformTemplate?: (
            transform: TransformProperties,
            generatedTransform: string
        ) => string
    }
}

export interface AccelerateConfig {
    /**
     * Plays a style of an element from this config and returns its cleanup.
     * Set it to `bindAccelerate`. Without it the value is driven from JS.
     */
    bind?: (
        element: HTMLElement,
        name: string,
        config: AccelerateConfig
    ) => VoidFunction
    factory: (animation: AnimationPlaybackControlsWithThen) => VoidFunction
    times: number[]
    keyframes: any[]
    ease?: EasingFunction | EasingFunction[]
    duration: number
    isTransformed?: boolean
}

export interface MotionValueOptions {
    owner?: Owner
}

export const collectMotionValues: { current: MotionValue[] | undefined } = {
    current: undefined,
}

/**
 * `MotionValue` is used to track the state and velocity of motion values.
 *
 * @public
 */
export class MotionValue<V = any> {
    /**
     * If a MotionValue has an owner, it was created internally within Motion
     * and therefore has no external listeners. It is therefore safe to animate via WAAPI.
     */
    owner?: Owner

    /**
     * The current state of the `MotionValue`.
     */
    private current: V | undefined

    /**
     * The previous state of the `MotionValue`.
     */
    private previous: V | undefined

    /**
     * The previous state of the `MotionValue` at the end of the previous frame.
     */
    private prevFrameValue: V | undefined

    /**
     * The last time the `MotionValue` was updated.
     */
    updatedAt: number

    /**
     * The time `prevFrameValue` was updated.
     */
    prevUpdatedAt: number | undefined

    /**
     * Add a passive effect to this `MotionValue`.
     *
     * A passive effect intercepts calls to `set`. For instance, `useSpring` adds
     * a passive effect that attaches a `spring` to the latest
     * set value. Hypothetically there could be a `useSmooth` that attaches an input smoothing effect.
     *
     * @internal
     */
    private passiveEffect?: PassiveEffect<V>
    private stopPassiveEffect?: VoidFunction

    /**
     * Whether the passive effect is active.
     */
    isEffectActive?: boolean

    /**
     * A reference to the currently-controlling animation.
     */
    animation?: MotionValueAnimation

    /**
     * The sole `change` subscriber. Most values have exactly one (an
     * effect or a follower), so it's stored and notified directly. A
     * SubscriptionManager is only created for a second subscriber.
     */
    private changeSubscriber?: Subscriber<V>

    /**
     * Tracks whether this value can output a velocity. Currently this is only true
     * if the value is numerical, but we might be able to widen the scope here and support
     * other value types.
     *
     * @internal
     */
    private canTrackVelocity: boolean | null = null

    /**
     * A list of MotionValues whose values are computed from this one.
     * This is a rough start to a proper signal-like dirtying system.
     */
    private dependents: Set<MotionValue> | undefined

    /**
     * Tracks whether this value should be removed
     */
    liveStyle?: boolean

    /**
     * Scroll timeline acceleration metadata. When set, VisualElement
     * can create a native WAAPI animation attached to a scroll timeline
     * instead of driving updates through JS.
     */
    accelerate?: AccelerateConfig

    /**
     * Limits from `constrain(value, options)`, read by gestures that
     * write to the value.
     */
    limits?: ValueLimits

    /**
     * Where the value comes to rest when it's sent towards `v`, from
     * `snap()` or `paginate()`. `animate()` and gesture releases aim
     * for it.
     */
    destination?: (v: number) => number

    /**
     * Called as a gesture grabs the value, and as the last lets go.
     */
    hold?: (held: boolean) => void

    /**
     * The gesture holding the value, from `holdValue()`. While it's
     * held, other gestures leave it alone and it doesn't settle.
     */
    holder?: unknown

    /**
     * @param init - The initiating value
     * @param config - Optional configuration options
     *
     * -  `transformer`: A function to transform incoming values with.
     */
    constructor(init: V, options: MotionValueOptions = {}) {
        this.setCurrent(init)
        this.owner = options.owner
    }

    setCurrent(current: V) {
        this.current = current
        this.updatedAt = time.now()

        if (this.canTrackVelocity === null && current !== undefined) {
            this.canTrackVelocity = isFloat(this.current)
        }
    }

    setPrevFrameValue(prevFrameValue: V | undefined = this.current) {
        this.prevFrameValue = prevFrameValue
        this.prevUpdatedAt = this.updatedAt
    }

    /**
     * Adds a function that will be notified when the `MotionValue` is updated.
     *
     * It returns a function that, when called, will cancel the subscription.
     *
     * When calling `onChange` inside a React component, it should be wrapped with the
     * `useEffect` hook. As it returns an unsubscribe function, this should be returned
     * from the `useEffect` function to ensure you don't add duplicate subscribers..
     *
     * ```jsx
     * export const MyComponent = () => {
     *   const x = useMotionValue(0)
     *   const y = useMotionValue(0)
     *   const opacity = useMotionValue(1)
     *
     *   useEffect(() => {
     *     function updateOpacity() {
     *       const maxXY = Math.max(x.get(), y.get())
     *       const newOpacity = transform(maxXY, [0, 100], [1, 0])
     *       opacity.set(newOpacity)
     *     }
     *
     *     const unsubscribeX = x.on("change", updateOpacity)
     *     const unsubscribeY = y.on("change", updateOpacity)
     *
     *     return () => {
     *       unsubscribeX()
     *       unsubscribeY()
     *     }
     *   }, [])
     *
     *   return <motion.div style={{ x }} />
     * }
     * ```
     *
     * @param subscriber - A function that receives the latest value.
     * @returns A function that, when called, will cancel this subscription.
     *
     * @deprecated
     */
    onChange(subscription: Subscriber<V>): () => void {
        if (process.env.NODE_ENV !== "production") {
            warnOnce(
                false,
                `value.onChange(callback) is deprecated. Switch to value.on("change", callback).`
            )
        }
        return this.on("change", subscription)
    }

    /**
     * A SubscriptionManager for each active event, made with the first
     * subscriber that needs one. Most values only ever have one change
     * subscriber, which is held without one.
     */
    private events?: {
        [key: string]: SubscriptionManager<any>
    }

    on<EventName extends keyof MotionValueEventCallbacks<V>>(
        eventName: EventName,
        callback: MotionValueEventCallbacks<V>[EventName]
    ): VoidFunction {
        if (eventName === "change") {
            this.addChangeSubscriber(callback)
            return () => this.removeChangeSubscriber(callback)
        }

        return ((this.events ||= {})[eventName] ||=
            new SubscriptionManager()).add(callback)
    }

    /**
     * on("change"), without making a function to unsubscribe, for
     * subscribers that unsubscribe with removeChangeSubscriber().
     */
    addChangeSubscriber(callback: Subscriber<V>) {
        const events = this.events

        if (!events?.change && !this.changeSubscriber) {
            this.changeSubscriber = callback
        } else {
            const change = ((this.events ||= {}).change ||=
                new SubscriptionManager())

            if (this.changeSubscriber) {
                change.add(this.changeSubscriber)
                this.changeSubscriber = undefined
            }
            change.add(callback)
        }
    }

    removeChangeSubscriber(callback: Subscriber<V>) {
        if (this.changeSubscriber === callback) {
            this.changeSubscriber = undefined
        } else {
            this.events?.change?.remove(callback)
        }
        this.stopIfUnobserved()
    }

    /**
     * If we have no more change listeners by the start
     * of the next frame, stop active animations.
     */
    private stopIfUnobserved() {
        frame.read(() => {
            if (!this.changeSubscriber && !this.events?.change?.getSize()) {
                this.stop()
            }
        })
    }

    clearListeners() {
        this.changeSubscriber = undefined
        for (const eventManagers in this.events) {
            this.events[eventManagers].clear()
        }
    }

    /**
     * Attaches a passive effect to the `MotionValue`.
     */
    attach(passiveEffect: PassiveEffect<V>, stopPassiveEffect: VoidFunction) {
        this.passiveEffect = passiveEffect
        this.stopPassiveEffect = stopPassiveEffect
    }

    /**
     * Sets the state of the `MotionValue`.
     *
     * @remarks
     *
     * ```jsx
     * const x = useMotionValue(0)
     * x.set(10)
     * ```
     *
     * @param latest - Latest value to set.
     * @param render - Whether to notify render subscribers. Defaults to `true`
     *
     * @public
     */
    set(v: V) {
        this.passiveEffect
            ? this.passiveEffect(
                  v,
                  (this.boundUpdateAndNotify ||= (v: V) =>
                      this.updateAndNotify(v))
              )
            : this.updateAndNotify(v)
    }

    setWithVelocity(prev: V, current: V, delta: number) {
        this.set(current)
        this.previous = undefined
        this.prevFrameValue = prev
        this.prevUpdatedAt = this.updatedAt - delta
    }

    /**
     * Set the state of the `MotionValue`, stopping any active animations,
     * effects, and resets velocity to `0`.
     */
    jump(v: V, endAnimation = true) {
        if (endAnimation) {
            /**
             * Stop first, as stopping a running animation can set the
             * value it's showing, which would replace v. Marking the value
             * as updated now skips a JS animation's catch-up tick on stop,
             * which could otherwise complete it.
             */
            this.updatedAt = time.now()
            this.stop()
        }
        this.updateAndNotify(v)
        this.previous = v
        this.prevUpdatedAt = this.prevFrameValue = undefined
        this.stopPassiveEffect?.()
    }

    dirty() {
        const { current, changeSubscriber } = this
        /**
         * One or the other exists. Subscribing during the direct
         * subscriber's call moves it into a new manager, which must not
         * then be notified for the same change.
         */
        if (changeSubscriber) {
            changeSubscriber(current!)
        } else {
            this.events?.change?.notify(current)
        }
    }

    addDependent(dependent: MotionValue) {
        ;(this.dependents ||= new Set()).add(dependent)
    }

    removeDependent(dependent: MotionValue) {
        this.dependents?.delete(dependent)
    }

    /**
     * updateAndNotify bound to this value, made only for a passive effect,
     * rather than one function per value.
     */
    private boundUpdateAndNotify?: (v: V) => void

    updateAndNotify(v: V) {
        const currentTime = time.now()

        /**
         * If we're updating the value during another frame or eventloop
         * than the previous frame, then the we set the previous frame value
         * to current.
         */
        const prev = (this.previous = this.current)

        if (this.updatedAt !== currentTime) {
            this.prevFrameValue = prev
            this.prevUpdatedAt = this.updatedAt
        }

        this.current = v
        this.updatedAt = currentTime

        if (this.canTrackVelocity === null && v !== undefined) {
            this.canTrackVelocity = isFloat(v)
        }

        // Update update subscribers
        if (v !== prev) {
            this.dirty()

            if (this.dependents) {
                for (const dependent of this.dependents) {
                    dependent.dirty()
                }
            }
        }
    }

    /**
     * Returns the latest state of `MotionValue`
     *
     * @returns - The latest state of `MotionValue`
     *
     * @public
     */
    get() {
        collectMotionValues.current?.push(this)

        /**
         * A value animating on the compositor isn't updated every frame,
         * so read it from its animation.
         */
        const sampled = this.animation?.liveValue?.()

        return sampled === undefined ? this.current! : (sampled as V)
    }

    /**
     * The value as last set. Unlike get(), this doesn't read an animation
     * running on the compositor, which renders the value itself.
     */
    getCurrent() {
        return this.current!
    }

    /**
     * @public
     */
    getPrevious() {
        return this.previous
    }

    /**
     * Returns the latest velocity of `MotionValue`
     *
     * @returns - The latest velocity of `MotionValue`. Returns `0` if the state is non-numerical.
     *
     * @public
     */
    getVelocity() {
        const currentTime = time.now()

        if (
            !this.canTrackVelocity ||
            this.prevFrameValue === undefined ||
            currentTime - this.updatedAt > MAX_VELOCITY_DELTA
        ) {
            return 0
        }

        const delta = Math.min(
            this.updatedAt - this.prevUpdatedAt!,
            MAX_VELOCITY_DELTA
        )

        const { current, prevFrameValue } = this

        // Casts because of parseFloat's poor typing
        return velocityPerSecond(
            typeof current === "number" && typeof prevFrameValue === "number"
                ? current - prevFrameValue
                : parseFloat(current as any) -
                      parseFloat(prevFrameValue as any),
            delta
        )
    }

    hasAnimated = false

    /**
     * Registers a new animation to control this `MotionValue`. Only one
     * animation can drive a `MotionValue` at one time.
     *
     * ```jsx
     * value.start()
     * ```
     *
     * @param animation - A function that starts the provided animation
     */
    start(startAnimation: StartValueAnimation) {
        return new Promise<void>((resolve) => this.run(startAnimation, resolve))
    }

    /**
     * As start(), without making a promise, for animations started
     * internally, which complete through their own controls.
     */
    run(startAnimation: StartValueAnimation, onComplete?: VoidFunction) {
        this.stop()
        this.hasAnimated = true

        /**
         * Guard against animations that complete before startAnimation
         * has returned.
         */
        let isComplete = false
        let animation: MotionValueAnimation | undefined
        // eslint-disable-next-line prefer-const -- read by the callback before assignment when completing synchronously
        animation = startAnimation(() => {
            isComplete = true
            this.events?.animationComplete?.notify()
            if (this.animation === animation) this.animation = undefined
            onComplete?.()
        })

        if (!isComplete) this.animation = animation

        this.events?.animationStart?.notify()
    }

    /**
     * Stop the currently active animation.
     *
     * @public
     */
    stop() {
        if (this.animation) {
            this.animation.stop()
            this.events?.animationCancel?.notify()
        }
        // Assign rather than delete to keep the object's shape stable
        this.animation = undefined
    }

    /**
     * Returns `true` if this value is currently animating.
     *
     * @public
     */
    isAnimating() {
        return !!this.animation
    }

    /**
     * Destroy and clean up subscribers to this `MotionValue`.
     *
     * The `MotionValue` hooks like `useMotionValue` and `useTransform` automatically
     * handle the lifecycle of the returned `MotionValue`, so this method is only necessary if you've manually
     * created a `MotionValue` via the `motionValue` function.
     *
     * @public
     */
    destroy() {
        this.dependents?.clear()
        this.events?.destroy?.notify()
        this.clearListeners()
        this.stop()
        this.stopPassiveEffect?.()
    }
}

export function motionValue<V>(init: V, options?: MotionValueOptions) {
    return new MotionValue<V>(init, options)
}
