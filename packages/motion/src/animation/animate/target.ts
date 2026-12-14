import { transformProps } from "../../render/transform-props"
import { motionValue } from "../../value/index"
import { accelerator } from "../accelerate"
import { invariant } from "../../utils/errors"
import { animateMotionValue } from "../animate-motion-value"
import { getValueTransition } from "../transition"
import type { ResolvedValues, TargetAndTransition, Transition } from "../types"
import { startAccelerated } from "./accelerated"
import { AnimateGroup } from "./group"

export interface AnimateTargetOptions {
    /** Overrides the target's own `transition`. */
    transition?: Transition | { [key: string]: any }
    /** Seconds, added to every value whose transition sets no delay. */
    delay?: number
    /** Overrides the target's own `transitionEnd`. */
    transitionEnd?: ResolvedValues
}

const last = (v: any) => (Array.isArray(v) ? v[v.length - 1] : v)

/**
 * Animates the values of a visual element (or a light owner from
 * `getOwner()`) to `target`, each with its own transition. The one path
 * every value animation of an element takes: hybrid `animate()`, React's
 * animation state, layout and drag.
 *
 * Values are got or created through `owner.getValue()`. `transitionEnd`
 * values are set once every value has finished. With a `group`, the
 * animations join it and the caller calls `group.childDone_()` once all
 * are added; otherwise a new group is returned ready to play.
 */
export const animateTarget = (
    owner: any,
    target: TargetAndTransition & { [key: string]: any },
    options: AnimateTargetOptions = {},
    group?: AnimateGroup
): AnimateGroup => {
    // Read without object rest, which is slow before code is optimised.
    const transition = options.transition ?? target.transition
    const transitionEnd = options.transitionEnd ?? target.transitionEnd
    const delay = options.delay ?? 0
    let pathed: boolean | undefined
    accelerator.start_ || (accelerator.start_ = startAccelerated)
    const isOwn = !group
    const animations = group || (group = new AnimateGroup())
    const getValue = (key: string) =>
        owner.getValue(key, owner.latestValues?.[key] ?? null)
    const path = transition?.path
    // Values without an element (single values) read nothing from the DOM.
    const element = owner.current === undefined ? undefined : owner

    /**
     * A visual element's willChange value with add() (useWillChange)
     * hears of each value that starts animating.
     */
    const willChange = owner.values?.get("willChange")

    const start = (key: string, value: any, keyframes: any, t: any) => {
        let controls: any
        key && willChange?.add?.(key)
        value.start(
            (onComplete: VoidFunction) =>
                (controls = animateMotionValue(
                    key,
                    value,
                    keyframes,
                    t,
                    element
                )(() => {
                    onComplete()
                    animations.childDone_()
                }))
        )
        animations.add_(controls)
    }

    if (path && ("x" in target || "y" in target)) {
        pathed = true
        /**
         * A path bends the movement of x and y: one progress animation
         * drives both, and the tangent's turn.
         */
        const x = getValue("x")
        const y = getValue("y")
        const rotate = getValue("pathRotation")
        const read = (v: any, key: string) =>
            parseFloat(v.get() ?? owner.readValue?.(key)) || 0
        const from = { x: read(x, "x"), y: read(y, "y") }
        const to = (key: "x" | "y") =>
            target[key] === undefined
                ? from[key]
                : parseFloat(last(target[key]))
        const sample = path(from, { x: to("x"), y: to("y") })
        const progress = motionValue(0)
        let point: any
        x.stop()
        y.stop()
        progress.on("change", (p: number) => {
            point = sample(p, point)
            x.set(point.x)
            y.set(point.y)
            rotate.set(p < 1 ? point.rotate : 0)
        })
        const { path: _, ...rest } = getValueTransition(transition, "x")!
        start("", progress, [0, 1], { delay, ...rest })
    }

    /**
     * Opacity in a call that animates a transform shares its compositor
     * animation. Alone, it starts quicker on its own.
     */
    let composes: unknown
    for (const key in target) transformProps.has(key) && (composes = 1)

    for (const key in target) {
        const keyframes = (target as any)[key]
        if (
            keyframes === undefined ||
            key === "transition" ||
            key === "transitionEnd" ||
            (pathed && (key === "x" || key === "y"))
        ) {
            continue
        }
        const valueTransition: any = {
            delay,
            ...getValueTransition(transition, key),
        }
        /**
         * An onUpdate needs every frame on the main thread. Spread into
         * the engine options, this flag keeps the value off WAAPI.
         */
        if (valueTransition.onUpdate) valueTransition.sync_ = 1
        if (key === "opacity") valueTransition.composes = composes
        // Reduced motion, set for the value or all of them, makes transforms instant.
        if (
            (valueTransition.reduceMotion ?? transition?.reduceMotion) &&
            transformProps.has(key)
        ) {
            valueTransition.type = false
        }
        if (process.env.NODE_ENV !== "production") {
            const { current } = owner
            invariant(
                !current ||
                    current.nodeType ||
                    (Array.isArray(keyframes) && keyframes[0] != null) ||
                    getValue(key).get() !== undefined,
                `"${key}" can't be read from the animated subject. Provide [from, to] keyframes.`,
                "effect-unreadable-value"
            )
        }
        start(key, getValue(key), keyframes, valueTransition)
    }

    if (transitionEnd) {
        animations.finished.then(() => {
            for (const key in transitionEnd) {
                getValue(key).set(transitionEnd[key])
            }
        })
    }

    isOwn && animations.childDone_()
    return animations
}
