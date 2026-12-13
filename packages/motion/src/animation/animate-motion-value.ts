import { MotionGlobalConfig } from "../config"
import { time } from "../frame/time"
import { warning } from "../utils/errors"
import { secondsToMilliseconds } from "../utils/time-conversion"
import { complex } from "../value-types/complex"
import type { MotionValue, StartAnimation } from "../value/index"
import { tryAccelerate } from "./accelerate"
import { JSAnimation } from "./JSAnimation"
import { flushKeyframeResolvers, requestKeyframes } from "./keyframes/resolver"
import {
    getDefaultTransition,
    getValueTransition,
    inferTransitionType,
    isTransitionDefined,
} from "./transition"
import type {
    AnimationPlaybackControls,
    AnyResolvedKeyframe,
    Transition,
    ValueAnimationOptions,
} from "./types"

/**
 * Numbers, colours and strings with them, but not references such as
 * "url(#a1)", whose digits are part of a name.
 */
const isAnimatable = (v: unknown) =>
    typeof v === "number" ||
    (complex.test(v) && !(v as string).startsWith("url("))

const isInvisible = (v: unknown) => v === "none" || v === "hidden"

/**
 * Whether keyframes can be blended: all contain numbers or colours, or
 * none do but one hides (display "none", visibility "hidden"), which the
 * mixer switches at the right end.
 */
const canAnimate = (keyframes: any[], name: string) => {
    const animatable = keyframes.filter(isAnimatable).length
    if (animatable && animatable < keyframes.length) {
        if (process.env.NODE_ENV !== "production") {
            const invalid = keyframes.find((v) => !isAnimatable(v))
            warning(
                false,
                `You are trying to animate ${name} from "${keyframes[0]}" to "${
                    keyframes[keyframes.length - 1]
                }". "${invalid}" is not an animatable value.`,
                "value-not-animatable"
            )
        }
        return false
    }
    return animatable || keyframes.some(isInvisible)
}

/**
 * Animations whose keyframes resolve within this many ms of being
 * requested start at the time they were requested.
 */
const maxResolveDelay = 40

/**
 * Returns a function that starts an animation of `value` to `target` (a
 * value or keyframes, `null` first meaning the current value) with the
 * transition for `name`, for `value.start()`. `transition` is in seconds.
 * `element` is the visual element the value renders to, if any.
 */
export const animateMotionValue =
    <V extends AnyResolvedKeyframe>(
        name: string,
        value: MotionValue<V>,
        target: V | Array<V | null>,
        transition: Transition = {},
        element?: any,
        isHandoff?: boolean
    ): StartAnimation =>
    (onComplete) => {
        const valueTransition = getValueTransition(transition, name) || {}
        const delay = valueTransition.delay ?? transition.delay ?? 0
        const keyframes: any[] = Array.isArray(target)
            ? [...target]
            : [null, target]
        if (keyframes.length < 2) keyframes.unshift(null)

        const options: ValueAnimationOptions = {
            keyframes,
            velocity: value.getVelocity(),
            ...valueTransition,
            delay:
                secondsToMilliseconds(delay as number) -
                (transition.elapsed || 0),
            name,
            motionValue: value,
            element,
            isHandoff,
            value_: value,
            // The value learns first, so a new animation started from the
            // transition's onComplete isn't cleared by this one.
            onComplete: () => {
                onComplete()
                valueTransition.onComplete?.()
            },
        }

        if (!isTransitionDefined(valueTransition)) {
            Object.assign(options, getDefaultTransition(name, options))
        }
        options.type = inferTransitionType(options)
        options.ease ??= keyframes.length > 2 ? undefined : "easeOut"
        // A duration that isn't a number of seconds gets the default.
        const { duration } = options
        if (duration! >= 0) options.duration = duration! * 1000
        else if (duration !== undefined) delete options.duration
        if (options.repeatDelay) options.repeatDelay *= 1000
        if (options.from !== undefined) keyframes[0] = options.from
        // Tweens and springs a timeline maps can become linear tweens.
        options.allowFlatten = !valueTransition.type && !valueTransition.ease

        const { skipAnimations, instantAnimations } = MotionGlobalConfig
        const last = keyframes[keyframes.length - 1]
        if (
            last !== null &&
            (options.type === false ||
                (options.duration === 0 && !options.repeatDelay) ||
                skipAnimations ||
                instantAnimations)
        ) {
            if (skipAnimations || instantAnimations) options.delay = 0
            const animation = createAnimation(options, [last])
            /**
             * The value changes before the next frame, so its completion
             * is heard there, unless it's replaced first. A visual
             * element's unseen value waits for the frame, so its onUpdate
             * comes first.
             */
            options.delay ||
                (value.get() === undefined && element?.scheduleRender) ||
                queueMicrotask(
                    () => animation.state === "running" && animation.complete()
                )
            return animation
        }

        let animation: AnimationPlaybackControls | undefined
        let finished: Promise<void> | undefined
        let resolveFinished: VoidFunction
        const requestedAt = time.now()
        let isSync = true

        const isPending = requestKeyframes({
            keyframes_: keyframes,
            name_: name,
            value_: value,
            element_: element,
            done_: (resolved, finalKeyframe) => {
                options.finalKeyframe = finalKeyframe
                if (!isSync && time.now() - requestedAt < maxResolveDelay) {
                    options.startTime ??= requestedAt
                }
                animation = createAnimation(
                    options,
                    canAnimate(resolved, name)
                        ? resolved
                        : [finalKeyframe ?? last]
                )
                finished && animation.finished.then(resolveFinished)
            },
        })

        isSync = false
        if (!isPending) return animation!

        /**
         * Controls for an animation that starts once its keyframes are
         * read. Awaiting it doesn't force the read; anything else does.
         */
        return new Proxy({} as AnimationPlaybackControls, {
            get: (_, key) => {
                if (!animation) {
                    if (key === "finished" || key === "then") {
                        finished ||= new Promise<void>(
                            (r) => (resolveFinished = r)
                        )
                        return key === "then"
                            ? finished.then.bind(finished)
                            : finished
                    }
                    flushKeyframeResolvers()
                }
                const v = (animation as any)[key]
                return typeof v === "function" ? v.bind(animation) : v
            },
            set: (_, key, v) => {
                animation || flushKeyframeResolvers()
                ;(animation as any)[key] = v
                return true
            },
        })
    }

/**
 * Starts the animation on WAAPI where it can run there, otherwise on the
 * main thread. A single keyframe plays as an instant change.
 */
const createAnimation = (
    options: ValueAnimationOptions,
    keyframes: any[]
): AnimationPlaybackControls => {
    options.keyframes = keyframes
    if (keyframes.length < 2) {
        options.type = "keyframes"
        options.duration = 0
        options.times = undefined
    }
    return tryAccelerate(options) || new JSAnimation(options)
}
