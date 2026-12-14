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
 * Numbers, "0", and strings with numbers or colours, but not references
 * such as "url(#a1)", whose digits are part of a name.
 */
const isAnimatable = (v: unknown) =>
    typeof v === "number" ||
    v === "0" ||
    (complex.test(v) && !(v as string).startsWith("url("))

/**
 * Whether keyframes can play: their ends are animatable (or the value is
 * `display` or `visibility`, which switch), and they change, or a spring
 * starts with velocity. Inertia given its own keyframes (a drag release)
 * always plays, as it may start out of bounds.
 */
const canAnimate = (
    keyframes: any[],
    { name, type, velocity }: ValueAnimationOptions,
    isOwn: boolean
) => {
    if (name === "display" || name === "visibility") return true
    const origin = keyframes[0]
    const target = keyframes[keyframes.length - 1]
    const isOrigin = isAnimatable(origin)
    if (!isOrigin || !isAnimatable(target)) {
        if (process.env.NODE_ENV !== "production") {
            warning(
                isOrigin === isAnimatable(target),
                `You are trying to animate ${name} from "${origin}" to "${target}". "${
                    isOrigin ? target : origin
                }" is not an animatable value.`,
                "value-not-animatable"
            )
        }
        return false
    }
    return (
        keyframes.some((v) => v !== origin) ||
        (velocity && (type === "spring" || typeof type === "function")) ||
        (isOwn && type === "inertia")
    )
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
        const valueTransition: any = getValueTransition(transition, name) || {}
        // value.start() sets this before it starts the animation.
        const token = value.done_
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
        /**
         * Stopped or cancelled, the value isn't animating any more (no
         * event: the animation ended without completing).
         */
        for (const key of ["onStop", "onCancel"]) {
            const callback = valueTransition[key]
            ;(options as any)[key] = () => {
                value.done_ === token &&
                    (value.done_ = value.animation = undefined)
                callback?.()
            }
        }

        if (!isTransitionDefined(valueTransition)) {
            Object.assign(options, getDefaultTransition(name, options))
        }
        options.type = inferTransitionType(options)
        options.ease ??= "easeOut"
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

        const isOwn = Array.isArray(target)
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
                const final = finalKeyframe ?? resolved[resolved.length - 1]
                const ok = canAnimate(resolved, options, isOwn)
                // Without a delay, a value that can't animate changes now.
                ok || options.delay || value.set(final)
                animation = createAnimation(
                    options,
                    ok ? resolved : [final]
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
