import type { KeyframeGenerator, SpringOptions } from "../animation/types"
import { generateLinearEasing } from "../easing/native"
import { clamp } from "../utils/clamp"
import { warning } from "../utils/errors"
import { getGeneratorDuration } from "./utils"

export interface SpringGeneratorOptions extends SpringOptions {
    keyframes?: number[]
    [key: string]: any
}

/**
 * Distance left (as a fraction) when a duration spring reaches its duration.
 */
const durationRemainder = 0.001

/**
 * A bounce-0 visualDuration spring has covered this much of its distance at
 * `visualDuration`: 1 - (1 + u) e^-u for u = 2π / 1.2.
 */
const visualPhase = 5.235987755982989

/**
 * Fraction of the distance left at ω·t = u for a critically damped or
 * overdamped spring released from rest.
 */
const remaining = (zeta: number, u: number) => {
    if (zeta === 1) return (1 + u) * Math.exp(-u)
    const s = Math.sqrt(zeta * zeta - 1)
    const slow = zeta - s
    const fast = zeta + s
    return (
        (fast * Math.exp(-slow * u) - slow * Math.exp(-fast * u)) /
        (fast - slow)
    )
}

/**
 * The u where `remaining(zeta, u)` falls to `target`, by bisection down to
 * adjacent floating point numbers.
 */
const solveRemaining = (zeta: number, target: number) => {
    let lower = 0
    let upper = 1
    let u: number
    while (remaining(zeta, upper) > target) upper *= 2
    while ((u = (lower + upper) / 2) !== lower && u !== upper) {
        remaining(zeta, u) > target ? (lower = u) : (upper = u)
    }
    return u
}

/**
 * Overdamped springs past this damping ratio creep towards their target for
 * seconds. They are used as stiff snaps (for example drag constraints), so
 * they settle once their fast mode has fully decayed.
 */
const maxCreepingDamping = 20

/**
 * The natural frequency (rad/s), damping ratio and, for a `duration`
 * spring, duration (ms) of a spring's options.
 */
export const springParams = (
    options: SpringGeneratorOptions
): [number, number, number | undefined] => {
    let invalid = false
    const physics = (key: string, allowZero?: boolean) => {
        const v = options[key]
        if (v === undefined) return
        const n = +v
        if (n < Infinity && (allowZero ? n >= 0 : n > 0)) return n
        invalid = true
    }
    const stiffness = physics("stiffness")
    const damping = physics("damping", true)
    const mass = physics("mass")
    process.env.NODE_ENV !== "production" &&
        warning(
            !invalid,
            "Spring stiffness and mass must be positive numbers and damping must be zero or more. Using the default for invalid values.",
            "spring-invalid-physics"
        )

    const positive = (v: any) => ((v = +v) > 0 && v < Infinity ? v : undefined)
    const visualDuration = positive(options.visualDuration)

    let omega: number
    let zeta: number
    let duration: number | undefined

    if (
        stiffness === undefined &&
        damping === undefined &&
        mass === undefined &&
        (visualDuration ||
            options.duration !== undefined ||
            options.bounce !== undefined)
    ) {
        let b = +options.bounce!
        b = clamp(-0.95, 0.95, Number.isFinite(b) ? b : 0.25)
        zeta = b < 0 ? 1 / (1 + b) : 1 - b

        if (visualDuration) {
            /**
             * Overdamped springs keep the visual arrival of bounce 0.
             */
            omega =
                (zeta > 1
                    ? solveRemaining(zeta, remaining(1, visualPhase))
                    : visualPhase) / visualDuration
        } else {
            let ms = positive(options.duration) || 800
            process.env.NODE_ENV !== "production" &&
                warning(
                    ms <= 10000,
                    "Spring duration must be 10 seconds or less",
                    "spring-duration-limit"
                )
            duration = ms = clamp(10, 10000, ms)
            omega =
                (zeta < 1
                    ? Math.log(
                          zeta /
                              (Math.sqrt(1 - zeta * zeta) * durationRemainder)
                      ) / zeta
                    : solveRemaining(zeta, durationRemainder)) /
                (ms / 1000)
        }
    } else {
        const k = stiffness || 100
        const m = mass || 1
        omega = Math.sqrt(k / m)
        zeta = (damping ?? 10) / (2 * Math.sqrt(k * m))
    }
    return [omega, zeta, duration]
}

/**
 * A damped spring between two numbers.
 *
 * - Physics: `stiffness`, `damping`, `mass` (any of them set).
 * - `visualDuration` (s) + `bounce`: reaches its target visually at
 *   `visualDuration` and keeps the value's velocity.
 * - `duration` (ms) + `bounce`: starts from rest and lands exactly at
 *   `duration`.
 *
 * Also callable as `spring(visualDuration, bounce)`.
 */
export function spring(
    optionsOrVisualDuration: SpringGeneratorOptions | number = {},
    bounce?: number
): KeyframeGenerator<number> {
    const options: SpringGeneratorOptions =
        typeof optionsOrVisualDuration === "object"
            ? optionsOrVisualDuration
            : { visualDuration: optionsOrVisualDuration, bounce }

    const [omega, zeta, duration] = springParams(options)

    let from: number
    let to: number
    let restSpeed: number
    let restDelta: number
    /** Displacement from `to` and velocity (units/s) at t seconds */
    let position: (t: number) => number
    let velocity: (t: number) => number

    const setup = (keyframes: number[] = [0, 1], initialVelocity?: number) => {
        from = keyframes[0]
        to = keyframes[keyframes.length - 1]
        const y0 = from - to
        const v0 = duration === undefined ? +initialVelocity! || 0 : 0
        const granular = Math.abs(y0) < 5
        restSpeed = options.restSpeed || (granular ? 0.01 : 2)
        restDelta = options.restDelta || (granular ? 0.005 : 0.5)

        if (zeta < 1) {
            const decay = zeta * omega
            const freq = omega * Math.sqrt(1 - zeta * zeta)
            const sinPosition = (v0 + decay * y0) / freq
            const sinVelocity = (decay * v0 + omega * omega * y0) / freq
            position = (t) =>
                Math.exp(-decay * t) *
                (y0 * Math.cos(freq * t) + sinPosition * Math.sin(freq * t))
            velocity = (t) =>
                Math.exp(-decay * t) *
                (v0 * Math.cos(freq * t) - sinVelocity * Math.sin(freq * t))
        } else if (zeta === 1) {
            const b = v0 + omega * y0
            position = (t) => Math.exp(-omega * t) * (y0 + b * t)
            velocity = (t) => Math.exp(-omega * t) * (v0 - omega * t * b)
        } else {
            const s = omega * Math.sqrt(zeta * zeta - 1)
            const fast = -zeta * omega - s
            const slow = (omega * omega) / fast
            const a = (v0 - fast * y0) / (slow - fast)
            const b = y0 - a
            const settled = zeta > maxCreepingDamping ? 300 / s : Infinity
            position = (t) =>
                t < settled
                    ? a * Math.exp(slow * t) + b * Math.exp(fast * t)
                    : 0
            velocity = (t) =>
                t < settled
                    ? slow * a * Math.exp(slow * t) +
                      fast * b * Math.exp(fast * t)
                    : 0
        }
    }

    setup(options.keyframes, options.velocity)

    const state = { done: false, value: from! }

    const generator: KeyframeGenerator<number> = {
        calculatedDuration: duration ?? null,
        next: (t) => {
            const s = t / 1000
            const displacement = position(s)
            state.done =
                duration === undefined
                    ? Math.abs(displacement) <= restDelta &&
                      Math.abs(velocity(s)) <= restSpeed
                    : t >= duration
            state.value = state.done ? to : t > 0 ? to + displacement : from
            return state
        },
        velocity: (t) =>
            duration !== undefined && t >= duration ? 0 : velocity(t / 1000),
        retarget: setup,
        toString: () => {
            const d = getGeneratorDuration(generator)
            return (
                d +
                "ms " +
                generateLinearEasing((p) => generator.next(d * p).value, d, 30)
            )
        },
    }

    return generator
}
