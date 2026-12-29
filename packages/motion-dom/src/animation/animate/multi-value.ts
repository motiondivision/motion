import {
    BezierDefinition,
    Easing,
    easingDefinitionToFunction,
    EasingFunction,
    isBezierDefinition,
    isEasingArray,
    MotionGlobalConfig,
    secondsToMilliseconds,
} from "motion-utils"
import { frame } from "../../frameloop"
import { time } from "../../frameloop/sync-time"
import type { MotionValue, StartAnimation } from "../../value"
import { MultiValueAnimation, ValueTrack } from "../MultiValueAnimation"
import { getFinalKeyframe } from "../keyframes/get-final"
import { KeyframeResolver as DefaultKeyframeResolver } from "../keyframes/KeyframesResolver"
import { AnimationElement } from "../keyframes/types"
import { fillWildcards } from "../keyframes/utils/fill-wildcards"
import { AnyResolvedKeyframe, ValueAnimationOptions } from "../types"
import { canAnimate } from "../utils/can-animate"
import { getDefaultTransition } from "../utils/default-transitions"
import { getValueTransition } from "../utils/get-value-transition"
import { isTransitionDefined } from "../utils/is-transition-defined"
import { makeAnimationInstant } from "../utils/make-animation-instant"
import { fillAnimationDefaults } from "../utils/resolved-options"
import { supportsBrowserAnimation } from "../waapi/supports/waapi"
import { supportsLinearEasing } from "../../utils/supports/linear-easing"
import { isGenerator } from "../generators/utils/is-generator"
import { replaceTransitionType } from "../utils/replace-transition-type"
import { mapEasingToNativeEasing } from "../waapi/easing/map-easing"
import { keyframes as keyframesType } from "../generators/keyframes"
import { spring } from "../generators/spring"
import { createGeneratorEasing } from "../generators/utils/create-generator-easing"
import type { getTransformComposition } from "../waapi/transforms/TransformAnimation"
import { isInspected } from "../utils/notify-inspector"
import { supportPlayback } from "../playback"

/**
 * What every value of one key in a call animates with, worked out once
 * for the call rather than once per value. Only the keyframes, delay and
 * velocity differ between them.
 */
export interface ValuePlan {
    /**
     * The value transition this plan was made from.
     * @internal
     */
    transition_: any
    /**
     * Options shared by each value's track.
     * @internal
     */
    base_: ValueAnimationOptions<any>
    /**
     * The easing as a function, for values that play on the shared animation.
     */
    ease?: unknown
    /** @internal */
    isInstant_: boolean
    /** @internal */
    isSkipped_: boolean
    /** @internal */
    isLong_: boolean
    target?: unknown
    /**
     * The WAAPI timing and keyframe easing its values pool on WAAPI with,
     * or false if they can't.
     * @internal
     */
    waapi_?: [KeyframeAnimationOptions, string[] | undefined] | false
}

/**
 * The shared animation one animate() call's values share, made by its first value,
 * and the plans its keys animate with.
 */
export interface MultiValueRef {
    animation?: MultiValueAnimation
    plans?: Record<string, ValuePlan>
}

/**
 * Value transitions differ between subjects by a stagger's delay, or a
 * sequence's times, so a plan is reused for a transition with the same
 * options otherwise.
 */
function isSameTransition(a: any, b: any) {
    if (a === b) return true
    let n = 0
    for (const key in a) {
        if (key !== "delay" && key !== "times" && !isSame(a[key], b[key])) {
            return false
        }
        n++
    }
    for (const _ in b) n--
    return n === 0
}

/**
 * Sequences make new easing arrays for each value.
 */
const isSame = (a: any, b: any) =>
    a === b ||
    (Array.isArray(a) &&
        Array.isArray(b) &&
        a.length === b.length &&
        a.every((v, i) => v === b[i]))

function makePlan(
    name: string,
    transition: any,
    keyframes: any[],
    element: AnimationElement | undefined
): ValuePlan {
    const base: any = {
        ease: "easeOut",
        ...transition,
        name,
        element,
        hasOnUpdate: !!transition.onUpdate,
    }
    base.onUpdate = base.onComplete = base.velocity = undefined

    /**
     * Without a transition for this value, it's given one for its kind.
     */
    if (!isTransitionDefined(transition)) {
        Object.assign(base, getDefaultTransition(name, { keyframes } as any))
    }

    base.duration &&= secondsToMilliseconds(base.duration)
    base.repeatDelay &&= secondsToMilliseconds(base.repeatDelay)

    const isInstant =
        base.type === false || (base.duration === 0 && !base.repeatDelay)
    const isSkipped = Boolean(
        MotionGlobalConfig.instantAnimations ||
            MotionGlobalConfig.skipAnimations ||
            element?.shouldSkipAnimations ||
            transition.skipAnimations
    )
    ;(isInstant || isSkipped) && makeAnimationInstant(base)

    base.allowFlatten = !transition.type && !transition.ease
    fillAnimationDefaults(base)

    return {
        transition_: transition,
        base_: base,
        isInstant_: isInstant,
        isSkipped_: isSkipped,
        isLong_: keyframes.length > 2,
        target: keyframes[1],
    }
}

/**
 * The last bezier made into a function, by its values. Each component
 * makes its own plans, so those in a list share it, and with it what it
 * worked out for the time they're all at.
 */
let lastBezier: BezierDefinition | undefined
let lastBezierEase: EasingFunction

/**
 * The plan's easing as a function, made once for its values on the shared animation.
 */
function planEase(plan: ValuePlan) {
    if (!("ease" in plan)) {
        const ease = plan.base_.ease as Easing | Easing[]
        if (isBezierDefinition(ease)) {
            if (!lastBezier?.every((point, i) => point === ease[i])) {
                lastBezierEase = easingDefinitionToFunction(ease)
                lastBezier = [...ease]
            }
            plan.ease = lastBezierEase
        } else {
            plan.ease = isEasingArray(ease)
                ? ease
                : easingDefinitionToFunction(ease)
        }
    }
    return plan.ease
}

function getPlan(
    ref: MultiValueRef,
    name: string,
    transition: any,
    keyframes: any[],
    element: AnimationElement | undefined
) {
    const plans = (ref.plans ||= {})
    let plan = plans[name]

    if (
        !plan ||
        !isSameTransition(plan.transition_, transition) ||
        plan.isLong_ !== keyframes.length > 2 ||
        (plan.target !== keyframes[1] &&
            (plan.target === 0 || keyframes[1] === 0)) ||
        plan.base_.element?.shouldSkipAnimations !==
            element?.shouldSkipAnimations
    ) {
        plan = plans[name] = makePlan(name, transition, keyframes, element)
    }

    return plan
}

/**
 * WAAPI timing and keyframe easing for a value. A tween's is made once
 * for its plan. A generator's depends on the value's own keyframes and
 * velocity.
 */
function waapiTiming(options: any, ease: any) {
    const { type, repeat = 0, repeatType, pseudoElement } = options
    let { duration = 300 } = options
    let made: SharedSpring | undefined

    if (isGenerator(type)) {
        /**
         * Without linear() to trace it with, WAAPI runs it as a tween.
         */
        if (supportsLinearEasing()) {
            if (type === spring) made = springEasing(options, 100)
            ;({ duration, ease } = made || type.applyToOptions!({ ...options }))
        }
    } else if (type !== keyframesType) {
        return false
    }

    const easing =
        made?.native ||
        mapEasingToNativeEasing(
            ease === "anticipate" ||
                ease === "backInOut" ||
                ease === "circInOut"
                ? easingDefinitionToFunction(ease)
                : ease,
            duration
        )
    if (made) made.native = easing
    const isArray = Array.isArray(easing)

    return [
        {
            duration,
            easing: isArray ? "linear" : easing,
            fill: "both",
            iterations: repeat + 1,
            direction: repeatType === "reverse" ? "alternate" : "normal",
            pseudoElement,
        },
        isArray ? easing : undefined,
    ] as [KeyframeAnimationOptions, string[] | undefined]
}

/**
 * Without a subject to read, the origin is the value's own, as the
 * default keyframe resolver reads it, without making one. A value without
 * one is set to its target, which its subscribers are told of.
 */
function resolveNow(target: any[], value: MotionValue) {
    const keyframes = [...target]

    if (keyframes[0] === null) {
        const current = value.get()
        keyframes[0] = current ?? keyframes[keyframes.length - 1]
        current === undefined && value.set(keyframes[0])
    }

    fillWildcards(keyframes)
    return keyframes
}

interface SharedSpring {
    ease: EasingFunction
    /**
     * In ms.
     */
    duration: number
    type: unknown
    /**
     * What sets its curve, whatever the distance.
     */
    curve: string
    /**
     * The easing as WAAPI runs it, once a value has needed it.
     */
    native?: string | string[]
}

/**
 * The springs that values started with at `springsAt`, by curve then by
 * distance. Each component of a list starts an animation of its own, but
 * they start together, so springs are shared between animations. The last
 * ones are kept until another starts at a later time, so they mustn't hold
 * on to an element.
 */
let springs: Record<string, Record<string, SharedSpring>> = {}
let springsAt: number | undefined

const physicsKeys = [
    "stiffness",
    "damping",
    "mass",
    "duration",
    "bounce",
    "visualDuration",
    "restDelta",
    "restSpeed",
]

/**
 * The physics of the last spring, and its curve. This runs for every value
 * that springs, and most share theirs with the last one, which is quicker
 * to compare than to write into a string.
 */
let lastPhysics: unknown[] | undefined
let lastCurve: string

/**
 * A spring made into an easing over a distance, as its applyToOptions()
 * does over 100.
 */
function springEasing(options: any, distance: number) {
    const { velocity, keyframes } = options
    const now = time.now()
    if (springsAt !== now) {
        springsAt = now
        springs = {}
    }

    if (!lastPhysics?.every((value, i) => value === options[physicsKeys[i]])) {
        lastPhysics = physicsKeys.map((key) => options[key])
        lastCurve = lastPhysics + ""
    }

    const curve = lastCurve
    const byDistance = (springs[curve] ||= {})

    /**
     * From rest it's the same for any keyframes. Otherwise its velocity
     * is relative to how far it moves.
     */
    const key = velocity ? [distance, velocity, keyframes] + "" : distance
    let shared = byDistance[key]

    if (!shared) {
        const { ease, duration } = createGeneratorEasing(
            options,
            distance,
            spring
        )
        shared = byDistance[key] = {
            ease,
            duration: secondsToMilliseconds(duration),
            type: keyframesType,
            curve,
        }
    }

    return shared
}

function resolve(
    track: ValueTrack,
    parent: MultiValueAnimation,
    value: MotionValue,
    element: AnimationElement | undefined,
    isSpring?: boolean
) {
    const { options } = track

    const onResolved = (keyframes: any[], finalKeyframe?: any) => {
        const { name, type, velocity, delay } = options

        /**
         * A value that can't animate between these keyframes is set to
         * its target.
         */
        const canAnimateValue = canAnimate(keyframes, name, type, velocity)
        if (!canAnimateValue) {
            if (MotionGlobalConfig.instantAnimations || !delay) {
                track.update_(
                    getFinalKeyframe(keyframes, options, finalKeyframe)
                )
            }
            keyframes[0] = keyframes[keyframes.length - 1]
            makeAnimationInstant(options)
            options.repeat = 0
        }

        ;(options as any).finalKeyframe = finalKeyframe
        options.keyframes = keyframes

        /**
         * A spring from rest follows the same curve over any distance.
         * Only when it's near and slow enough to stop depends on how far
         * it moves. So it's made into an easing over the distance the
         * value moves, shared by the values that move as far. An element's
         * transforms then compose into two keyframes rather than many
         * sampled ones, which the browser parses slowly.
         */
        if (isSpring && canAnimateValue) {
            const shared = springEasing(
                options,
                Math.abs(parseFloat(keyframes[1]) - parseFloat(keyframes[0])) ||
                    100
            )
            options.ease = shared.ease
            options.duration = shared.duration
            ;(options as any).type = shared.type
            ;(options as any).curve = shared.curve
        }

        if (
            canAnimateValue &&
            !track.composition &&
            supportsBrowserAnimation(options as any)
        ) {
            replaceTransitionType(options, keyframesType)
            const { plan_: plan } = track
            const timing =
                options.type === keyframesType
                    ? (plan.waapi_ ??= waapiTiming(options, plan.base_.ease))
                    : waapiTiming(options, plan.base_.ease)

            if (track.isStopped_ || (parent as any).isStopped_) return
            if (timing) {
                try {
                    return parent.pool(
                        track,
                        value.owner!.current as Element,
                        timing
                    )
                } catch {}
            }
        }

        track.init_()
    }

    const KeyframeResolver =
        element && (element.KeyframeResolver || DefaultKeyframeResolver)

    if (KeyframeResolver) {
        const resolver = new KeyframeResolver(
            options.keyframes,
            onResolved,
            options.name,
            value,
            element as any
        )
        track.resolver_ = resolver
        resolver.scheduleResolve()
    } else {
        onResolved(resolveNow(options.keyframes, value))
    }
}

/**
 * Add a value to the caller's shared clock. Without one, give the
 * value a clock of its own and start it here.
 */
export const startValueAnimation =
    <V extends AnyResolvedKeyframe>(
        shared: MultiValueRef | undefined,
        name: string,
        value: MotionValue<V>,
        target: any,
        transition: any = {},
        getComposition?: typeof getTransformComposition,
        element?: AnimationElement,
        composes?: boolean,
        /**
         * It carries on from an optimised appear animation, so it's never
         * set straight to its target, and reads its origin from its value
         * rather than the element.
         */
        isHandoff?: boolean
    ): StartAnimation =>
    (onComplete) => {
        const ref = shared || {}
        const valueTransition = getValueTransition(transition, name) || {}
        const keyframes = Array.isArray(target) ? target : [null, target]
        const plan = getPlan(ref, name, valueTransition, keyframes, element)
        const { base_: base } = plan

        /**
         * Delay inherits from the root transition, unlike the rest.
         */
        const delay = plan.isSkipped_
            ? 0
            : -(
                  (transition.elapsed || 0) -
                  secondsToMilliseconds(
                      valueTransition.delay || transition.delay || 0
                  )
              )

        /**
         * Support deprecated way to set initial value. Prefer keyframe
         * syntax.
         */
        if (base.from !== undefined) keyframes[0] = base.from

        /**
         * Set straight to the target, without an animation.
         */
        if (
            (plan.isSkipped_ || (plan.isInstant_ && !delay)) &&
            !isHandoff &&
            value.get() !== undefined
        ) {
            const finalKeyframe = getFinalKeyframe(keyframes, valueTransition)

            if (finalKeyframe !== undefined) {
                frame.update(() => {
                    value.set(finalKeyframe)
                    valueTransition.onUpdate?.(finalKeyframe)
                    onComplete()
                    valueTransition.onComplete?.()
                })
                return
            }
        }

        const velocity =
            "velocity" in valueTransition
                ? valueTransition.velocity
                : value.getVelocity()

        /**
         * Transforms and other compositor values on an HTML element join
         * its group, which plays them in one WAAPI animation.
         */
        const composition = getComposition?.(name, value, composes)

        /**
         * An inspector controls the animations it is told of, including
         * those of components, which hand out no controls otherwise. It
         * runs on development builds, so that production builds of
         * components stay without the code.
         */
        process.env.NODE_ENV !== "production" &&
            isInspected() &&
            supportPlayback()

        const parent = (ref.animation ||= new MultiValueAnimation(base.driver))
        const parentOptions = parent.options
        if (base.autoplay === false) parentOptions.autoplay = false
        parentOptions.startTime ??= base.startTime

        /**
         * Then, or if it must start now, its origin is its value's.
         */
        const resolveElement = isHandoff || base.isSync ? undefined : element

        const options: ValueAnimationOptions<any> = {
            ...base,
            element: resolveElement,
            ease: composition ? base.ease : (planEase(plan) as any),
            keyframes,
            times: valueTransition.times,
            delay,
            velocity,
            motionValue: value,
        }

        /**
         * A spring from rest is made into an easing once its keyframes
         * are read.
         */
        const { type } = options as any
        const isSpring =
            composition && (type === "spring" || type === spring) && !velocity

        const track = parent.add(options, value, plan, onComplete)
        track.composition = composition

        resolve(track, parent, value, resolveElement, isSpring)
        shared || parent.start()

        return track
    }
