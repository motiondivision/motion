import { applyGeneratorOptions } from "../../generators/apply"
import { invariant } from "../../utils/errors"
import { resolveElements } from "../../utils/resolve-elements"
import { getValueTransition } from "../transition"
import type {
    AnimationSequence,
    Easing,
    SequenceOptions,
    ValueAnimationWithDynamicDelay,
} from "../types"
import type { NativeAnimationOptions } from "../waapi/native"
import { resolveMiniKeyframes, startMiniAnimations } from "./start"

interface Track {
    element: Element
    name: string
    keyframes: any[]
    /** Seconds from the start of the sequence. */
    at: number[]
    /** Easing from each keyframe to the next. */
    ease: Easing[]
}

/**
 * Plays a sequence of `[target, keyframes, options]` segments with WAAPI
 * only. Each value of each element becomes one WAAPI animation over the
 * whole sequence. `at` places a segment: seconds, `"+0.5"`/`"-0.5"` from
 * the end of the previous segment, `"<"` at the start of the previous
 * segment, or a label (a string segment marks a label).
 */
export const animateSequence = (
    sequence: AnimationSequence,
    {
        defaultTransition,
        duration: sequenceDuration,
        ...options
    }: SequenceOptions = {},
    scope?: Element | Document | { current?: Element | null } | null
) => {
    const tracks = new Map<Element, Record<string, Track>>()
    const list: Track[] = []
    const labels: Record<string, number> = {}
    let prevStart = 0
    let currentTime = 0
    let totalDuration = 0

    for (const segment of sequence) {
        if (typeof segment === "string") {
            labels[segment] = currentTime
            continue
        }
        const [target, keyframes, { at, ...transition } = {} as any] =
            segment as any[]
        const start =
            at === undefined
                ? currentTime
                : typeof at === "number"
                ? at
                : at[0] === "<"
                ? prevStart + (parseFloat(at.slice(1)) || 0)
                : at[0] === "+" || at[0] === "-"
                ? Math.max(0, currentTime + parseFloat(at))
                : labels[at] ?? currentTime
        let end = start

        const elements = resolveElements(target, scope)
        const total = elements.length
        if (process.env.NODE_ENV !== "production") {
            invariant(
                !!total,
                "No valid elements provided",
                "no-valid-elements"
            )
        }

        for (let i = 0; i < total; i++) {
            const element = elements[i]
            let values = tracks.get(element)
            values || tracks.set(element, (values = {}))
            for (const name in keyframes) {
                let track = values[name]
                const resolved = resolveMiniKeyframes(
                    element,
                    name,
                    keyframes[name],
                    track &&
                        (() => track!.keyframes[track!.keyframes.length - 1])
                )
                const valueTransition: ValueAnimationWithDynamicDelay = {
                    ...defaultTransition,
                    ...getValueTransition(transition, name),
                }
                const { type, delay = 0, times } = valueTransition
                let { duration = 0.3, ease = "easeOut" } = valueTransition
                if (typeof type === "function") {
                    const generated = applyGeneratorOptions({
                        ...(valueTransition as any),
                        duration: duration * 1000,
                    })
                    duration = generated.duration! / 1000
                    ease = generated.ease as Easing
                }
                const segmentStart =
                    start +
                    (typeof delay === "function" ? delay(i, total) : delay)

                if (!track) {
                    values[name] = track = {
                        element,
                        name,
                        keyframes: [],
                        at: [],
                        ease: [],
                    }
                    list.push(track)
                }
                const { keyframes: k, at: t, ease: e } = track
                if (k.length) {
                    // Hold the previous value until this segment starts
                    e[e.length - 1] = "linear"
                } else if (segmentStart > 0) {
                    k.push(resolved[0])
                    t.push(0)
                    e.push("linear")
                }
                const last = resolved.length - 1
                for (let j = 0; j <= last; j++) {
                    k.push(resolved[j])
                    t.push(segmentStart + duration * (times?.[j] ?? j / last))
                    e.push(
                        Array.isArray(ease)
                            ? ease[j] ?? "linear"
                            : (ease as Easing)
                    )
                }
                end = Math.max(end, segmentStart + duration)
            }
        }
        prevStart = start
        currentTime = end
        totalDuration = Math.max(totalDuration, end)
    }

    const divisor = totalDuration || 1
    const pending: NativeAnimationOptions[] = []
    for (const { element, name, keyframes, at, ease } of list) {
        if (at[at.length - 1] < totalDuration) {
            keyframes.push(keyframes[keyframes.length - 1])
            at.push(totalDuration)
            ease.push("linear")
        }
        pending.push({
            ...options,
            element,
            name,
            keyframes,
            times: at.map((time) => time / divisor),
            ease,
            duration: (sequenceDuration ?? totalDuration) * 1000,
            delay: ((options.delay as number) || 0) * 1000,
        })
    }
    return startMiniAnimations(pending)
}
