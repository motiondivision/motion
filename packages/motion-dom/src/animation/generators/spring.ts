import {
    clamp,
    millisecondsToSeconds,
    secondsToMilliseconds,
    warning,
} from "motion-utils"
import {
    AnimationState,
    KeyframeGenerator,
    SpringOptions,
    Transition,
    ValueAnimationOptions,
} from "../types"
import { generateLinearEasing } from "../waapi/utils/linear"
import {
    calcGeneratorDuration,
    maxGeneratorDuration,
} from "./utils/calc-duration"
import { createGeneratorEasing } from "./utils/create-generator-easing"

// Default spring physics
const defaultStiffness = 100
const defaultDamping = 10
const defaultMass = 1.0

// Default duration/bounce-based options
const defaultDuration = 800 // in ms
const defaultBounce = 0.3
const defaultVisualDuration = 0.3 // in seconds

// Rest thresholds
const restSpeedGranular = 0.01
const restSpeedDefault = 2
const restDeltaGranular = 0.005
const restDeltaDefault = 0.5

// Limits
const minDuration = 0.01 // in seconds
const maxDuration = 10.0 // in seconds
const minDamping = 0.05

/**
 * Maps bounce to a damping ratio as SwiftUI does: 0 is critically damped, and
 * it approaches undamped towards 1 and infinitely overdamped towards -1. Both
 * ends are limited so the spring still moves and settles.
 */
const bounceToDampingRatio = (bounce: number) =>
    bounce < 0
        ? 1 / Math.max(1 + bounce, minDamping)
        : Math.max(1 - bounce, minDamping)

/**
 * How many radians a spring's undamped frequency covers by its defining time,
 * given how many the critically damped one does. Overdamped, it has as far
 * left to go by then, so a negative bounce changes the shape of the curve, not
 * when it arrives. The two agree at a damping ratio of 1, so there's no jump
 * at a bounce of 0.
 *
 * Solved by Newton on the remaining distance (times fast - slow), which is
 * convex from criticalFreqTime onwards. criticalFreqTime is always below the
 * answer, so it converges from below without overshooting.
 */
function overdampedFreqTime(dampingRatio: number, criticalFreqTime: number) {
    const root = Math.sqrt(dampingRatio * dampingRatio - 1)
    const slow = dampingRatio - root
    const fast = dampingRatio + root
    const target =
        2 * root * Math.exp(-criticalFreqTime) * (1 + criticalFreqTime)
    let freqTime = criticalFreqTime

    for (let i = 0; i < 11; i++) {
        const slowDecay = Math.exp(-slow * freqTime)
        const fastDecay = Math.exp(-fast * freqTime)
        freqTime -=
            (fast * slowDecay - slow * fastDecay - target) /
            (fastDecay - slowDecay)
    }

    return freqTime
}

/**
 * Spring physics must be finite. stiffness and mass are also divisors so must
 * be positive, whereas a damping of 0 is a valid, perpetually oscillating
 * spring. Relational rather than Number.isFinite so numeric strings still
 * coerce.
 */
const isValidPhysics = (value: number | undefined, canBeZero?: boolean) =>
    (canBeZero ? value! >= 0 : value! > 0) && value! < Infinity

/**
 * Returns value if it's usable spring physics, otherwise undefined so callers
 * fall back to the default. An explicit `undefined`, e.g. from a forwarded
 * optional prop, must fall back too. Invalid physics would otherwise resolve
 * to NaN spring values that never report done.
 */
function resolvePhysics(value: number | undefined, canBeZero?: boolean) {
    if (isValidPhysics(value, canBeZero)) return value

    if (process.env.NODE_ENV !== "production") {
        warning(
            value === undefined || (value as unknown) === "auto",
            "Spring stiffness and mass must be positive, damping 0 or greater",
            "spring-invalid-physics"
        )
    }

    return undefined
}

export const getSpringOptions = (options: SpringOptions) => ({
    ...options,
    ...resolveSpringOptions(options),
})

/**
 * Only what the generator reads. Every spring value resolves these as it
 * starts, and its options are many, so they aren't copied too.
 */
function resolveSpringOptions(options: SpringOptions) {
    /**
     * Resolve physics before choosing between physics- and duration-based
     * resolution, so an invalid stiffness doesn't also silently discard a
     * valid duration/bounce.
     */
    const validStiffness = resolvePhysics(options.stiffness)
    const validDamping = resolvePhysics(options.damping, true)
    const validMass = resolvePhysics(options.mass as number)

    const springOptions = {
        duration: options.duration,
        stiffness: validStiffness ?? defaultStiffness,
        damping: validDamping ?? defaultDamping,
        mass: validMass ?? defaultMass,
        isResolvedFromDuration: false,
        // stiffness/damping/mass overrides duration/bounce
        isTimeDefined:
            (validStiffness ?? validDamping ?? validMass) === undefined &&
            (options.duration !== undefined || options.bounce !== undefined),
    }

    if (springOptions.isTimeDefined) {
        const {
            visualDuration,
            duration = defaultDuration,
            bounce = visualDuration ? 0 : defaultBounce,
        } = options
        const dampingRatio = bounceToDampingRatio(bounce)

        /**
         * The time that defines the spring, and how many radians its
         * undamped frequency covers by then.
         */
        let seconds = visualDuration!
        let freqTime = (2 * Math.PI) / 1.2

        if (!visualDuration) {
            process.env.NODE_ENV !== "production" &&
                warning(
                    duration <= secondsToMilliseconds(maxDuration),
                    "Spring duration must be 10 seconds or less",
                    "spring-duration-limit"
                )

            seconds = clamp(
                minDuration,
                maxDuration,
                millisecondsToSeconds(duration)
            )
            springOptions.duration = secondsToMilliseconds(seconds)
            springOptions.isResolvedFromDuration = true

            /**
             * It starts from rest, and at its duration its envelope has
             * 0.001 of the distance left. Underdamped, that's when
             * ratio / sqrt(1 - ratio ** 2) * exp(-ratio * x) = 0.001.
             * Critically damped, it's when (1 + x) * exp(-x) = 0.001, whose
             * root is constant.
             */
            freqTime =
                dampingRatio < 1
                    ? Math.log(
                          (1000 * dampingRatio) /
                              Math.sqrt(1 - dampingRatio * dampingRatio)
                      ) / dampingRatio
                    : 9.233413476451586
        }

        if (dampingRatio > 1) {
            freqTime = overdampedFreqTime(dampingRatio, freqTime)
        }

        const undampedFreq = freqTime / seconds
        springOptions.stiffness = undampedFreq * undampedFreq
        springOptions.damping = 2 * dampingRatio * undampedFreq

        /**
         * Time options can degenerate: a NaN bounce gives a NaN damping, an
         * infinite visualDuration a 0 stiffness. Replace the two together, so
         * the relationship duration resolution establishes between them is
         * never left half-overwritten.
         */
        if (
            !isValidPhysics(springOptions.stiffness) ||
            !isValidPhysics(springOptions.damping, true)
        ) {
            springOptions.stiffness = defaultStiffness
            springOptions.damping = defaultDamping
        }
    }

    return springOptions
}

/**
 * What an underdamped spring's exp/sin/cos terms last came to. They
 * depend only on its physics and t, not on its origin, target or velocity.
 * Springs made one after another with the same physics share one, as those
 * of a list do, so when they start together only the first works it out.
 */
let lastWave: Record<string, number> = {}

function springGenerator(
    optionsOrVisualDuration:
        | ValueAnimationOptions<number>
        | number = defaultVisualDuration,
    bounce = defaultBounce
): KeyframeGenerator<number> {
    const options =
        typeof optionsOrVisualDuration !== "object"
            ? ({
                  visualDuration: optionsOrVisualDuration,
                  keyframes: [0, 1],
                  bounce,
              } as ValueAnimationOptions<number>)
            : optionsOrVisualDuration

    /**
     * The functions below mustn't read options. A shared easing keeps them,
     * and options lead to the element.
     */
    const { restSpeed, restDelta } = options
    const origin = options.keyframes[0]
    const target = options.keyframes[options.keyframes.length - 1]

    /**
     * This is the Iterator-spec return value. We ensure it's mutable rather than using a generator
     * to reduce GC during animation.
     */
    const state: AnimationState<number> = { done: false, value: origin }

    const {
        stiffness,
        damping,
        mass,
        duration,
        isResolvedFromDuration,
        isTimeDefined,
    } = resolveSpringOptions(options)

    /**
     * A duration spring must end exactly at its duration, and it's settled
     * from rest by then. Inherited velocity could leave it still moving, so
     * it starts from rest. Every other spring, visualDuration included, ends
     * when it comes to rest, so inherits velocity as its initial condition.
     */
    const inheritVelocity = (velocity: number) =>
        isResolvedFromDuration ? 0 : -millisecondsToSeconds(velocity)

    const dampingRatio = damping / (2 * Math.sqrt(stiffness * mass))
    const undampedAngularFreq = millisecondsToSeconds(
        Math.sqrt(stiffness / mass)
    )
    const decay = dampingRatio * undampedAngularFreq

    /**
     * Everything that changes when the spring is retargeted: written by
     * retarget() and update(), read by the resolvers. Grouped on one object,
     * like the coefficients (c) below. Writing doubles to object fields
     * measured marginally faster than to captured let variables in optimised
     * code; neither allocates, so this is a grouping choice, not a GC one.
     */
    const s = {
        target,
        delta: target - origin,
        velocity: inheritVelocity(options.velocity!) || 0,
        restSpeed: 0,
        restDelta: 0,
    }

    /**
     * If we're working on a granular scale, use smaller defaults for determining
     * when the spring is finished.
     *
     * These defaults have been selected empirically based on what strikes a good
     * ratio between feeling good and finishing as soon as changes are imperceptible.
     */
    const setRestThresholds = () => {
        const isGranularScale = Math.abs(s.delta) < 5
        s.restSpeed =
            restSpeed ||
            (isGranularScale ? restSpeedGranular : restSpeedDefault)
        s.restDelta =
            restDelta ||
            (isGranularScale ? restDeltaGranular : restDeltaDefault)
    }
    setRestThresholds()

    let resolveSpring: (v: number) => number
    let resolveVelocity: (t: number) => number

    /**
     * Derives the coefficients that depend on origin, target and initial
     * velocity. Called once now and again whenever the spring is retargeted.
     */
    let update: VoidFunction

    if (dampingRatio < 1) {
        const angularFreq =
            undampedAngularFreq * Math.sqrt(1 - dampingRatio * dampingRatio)

        /**
         * A is the position coefficient, sinC/cosC the coefficients of the
         * analytical derivative (px/ms). The exp/sin/cos terms are
         * memoized by t independently of the target: a spring retargeted
         * every frame samples the same t each frame and skips the
         * transcendentals entirely.
         */
        const c = { A: 0, sinC: 0, cosC: 0 }
        const wave =
            lastWave.decay === decay && lastWave.freq === angularFreq
                ? lastWave
                : (lastWave = {
                      decay,
                      freq: angularFreq,
                      t: -1,
                      env: 0,
                      sin: 0,
                      cos: 0,
                  })

        update = () => {
            c.A = (s.velocity + decay * s.delta) / angularFreq
            c.sinC = decay * c.A + s.delta * angularFreq
            c.cosC = decay * s.delta - c.A * angularFreq
        }

        const sample = (t: number) => {
            if (t !== wave.t) {
                wave.t = t
                wave.env = Math.exp(-decay * t)
                wave.sin = Math.sin(angularFreq * t)
                wave.cos = Math.cos(angularFreq * t)
            }
        }

        // Underdamped spring
        resolveSpring = (t: number) => {
            sample(t)
            return s.target - wave.env * (c.A * wave.sin + s.delta * wave.cos)
        }

        resolveVelocity = (t: number) => {
            sample(t)
            return wave.env * (c.sinC * wave.sin + c.cosC * wave.cos)
        }
    } else if (dampingRatio === 1) {
        const c = { C: 0 }
        update = () => {
            c.C = s.velocity + undampedAngularFreq * s.delta
        }

        // Critically damped spring
        resolveSpring = (t: number) =>
            s.target - Math.exp(-undampedAngularFreq * t) * (s.delta + c.C * t)

        // Analytical derivative of critically damped spring (px/ms)
        resolveVelocity = (t: number) =>
            Math.exp(-undampedAngularFreq * t) *
            (undampedAngularFreq * c.C * t - s.velocity)
    } else {
        /**
         * Overdamped spring: the sum of a slow and a fast decaying
         * exponential, so no term can overflow however heavily it's damped.
         */
        const dampedAngularFreq =
            undampedAngularFreq * Math.sqrt(dampingRatio * dampingRatio - 1)
        const slow = decay - dampedAngularFreq
        const fast = decay + dampedAngularFreq

        /**
         * Physics-defined springs keep a non-physical limit: once
         * dampedAngularFreq * t passes 300, both terms decay at the damping
         * rate. Heavily overdamped drag springs (dragElastic: 0,
         * dragTransition) rely on this to settle almost at once rather than
         * creep at stiffness / damping. It only applies when reached within
         * 300ms (a dampedAngularFreq of 1 rad/ms), so it reads as a stiff
         * spring snapping into place: any later and it cuts off a slow spring
         * that's visibly still moving (#1207). Negative bounce needs the
         * exact curve, so time-defined springs are exempt.
         */
        const limit =
            dampedAngularFreq < 1 || isTimeDefined
                ? Infinity
                : 300 / dampedAngularFreq
        const decayAt = (rate: number, t: number) =>
            Math.exp(t > limit ? (decay - rate) * limit - decay * t : -rate * t)

        const c = { S: 0, F: 0 }
        update = () => {
            const P = (s.velocity + decay * s.delta) / dampedAngularFreq
            c.S = (s.delta + P) / 2
            c.F = (s.delta - P) / 2
        }

        resolveSpring = (t: number) =>
            s.target - c.S * decayAt(slow, t) - c.F * decayAt(fast, t)

        // Analytical derivative of overdamped spring (px/ms)
        resolveVelocity = (t: number) =>
            slow * c.S * decayAt(slow, t) + fast * c.F * decayAt(fast, t)
    }

    update()

    const calculatedDuration = isResolvedFromDuration ? duration || null : null

    const generator = {
        calculatedDuration,
        /**
         * Aim the spring at a new target from its current position and
         * velocity, reusing the resolved physics and closures.
         */
        retarget: (keyframes: number[], newVelocity: number) => {
            s.target = keyframes[keyframes.length - 1]
            s.delta = s.target - keyframes[0]
            s.velocity = inheritVelocity(newVelocity)
            // Default thresholds depend on the scale of the new delta
            if (!(restSpeed && restDelta)) setRestThresholds()
            // Invalidate any duration lazily cached by JSAnimation
            generator.calculatedDuration = calculatedDuration
            state.done = false
            update()
        },
        velocity: (t: number) => secondsToMilliseconds(resolveVelocity(t)),
        next: (t: number) => {
            const current = resolveSpring(t)

            if (!isResolvedFromDuration) {
                const currentVelocity = secondsToMilliseconds(
                    resolveVelocity(t)
                )
                state.done =
                    Math.abs(currentVelocity) <= s.restSpeed &&
                    Math.abs(s.target - current) <= s.restDelta
            } else {
                state.done = t >= duration!
            }

            state.value = state.done ? s.target : current

            return state
        },
        toString: () => {
            const easingDuration = Math.min(
                calcGeneratorDuration(generator),
                maxGeneratorDuration
            )

            const easing = generateLinearEasing(
                (progress: number) =>
                    generator.next(easingDuration * progress).value,
                easingDuration,
                30
            )

            return easingDuration + "ms " + easing
        },
    }

    return generator
}

const spring = /* @__PURE__ */ Object.assign(springGenerator, {
    applyToOptions: (options: Transition) => {
        const generatorOptions = createGeneratorEasing(
            options as any,
            100,
            springGenerator
        )

        options.ease = generatorOptions.ease
        options.duration = secondsToMilliseconds(generatorOptions.duration)
        options.type = "keyframes"
        return options
    },
})

export { spring }
