import { isEasingArray } from "../../easing/utils"
import { spring } from "../../generators/spring"
import { getGeneratorDuration } from "../../generators/utils"
import { transformProps } from "../../render/transform-props"
import { invariant } from "../../utils/errors"
import { resolveElements } from "../../utils/resolve-elements"
import { isMotionValue, motionValue, type MotionValue } from "../../value/index"
import { getOwner } from "../animate/subject"
import { getValueTransition, inferTransitionType } from "../transition"
import type { At } from "../types"

/**
 * One item of a timeline: a segment (its array is its handle), a label, a
 * nested sequence or timeline, or a callback (a pause with `pause_`). `at_`
 * overrides any `at` the item sets itself.
 */
export interface Entry {
    item_: any
    at_?: At
    pause_?: unknown
}

/**
 * A keyframe of a value on the timeline: [seconds, value (null: the one
 * before), easing of the span that ends here].
 */
type Point = [number, any, any]

export interface ValueTrack {
    owner_: any
    key_: string
    pts_: Point[]
    /** Other transition options (mixer, driver, onUpdate ...). */
    t_: any
}

export interface Compiled {
    vals_: Map<MotionValue, ValueTrack>
    labels_: Map<string, number>
    /** [seconds, callback, is a pause] */
    cbs_: [number, Function, unknown][]
    /** The end of the last segment to end, in seconds. */
    end_: number
}

/** Start and end of the previous segment, in seconds. */
export interface Position {
    s: number
    e: number
}

/**
 * The time (seconds) an `at` refers to: a number (relative to `base`),
 * "+n"/"-n" after the previous segment's end, "<" or "<+n" from its start,
 * a label (optionally with an offset) or "end".
 */
export const max = Math.max

const linear = "linear"

const segmentOptions = /^(delay|duration|ease|times|type|repeat|at)$/

export const resolveAt = (
    at: At | undefined,
    pos: Position,
    labels: Map<string, number>,
    end: number,
    base = 0
): number => {
    const ref = (name: string): number =>
        name === "<"
            ? pos.s
            : labels.get(name) ?? (name === "end" ? end : pos.e)
    const m = /^(.*?)([+-][\d.]+)$/.exec(at as string)
    return max(
        0,
        typeof at === "number"
            ? base + at
            : typeof at !== "string"
            ? pos.e
            : m && !labels.has(at)
            ? ref(m[1]) + +m[2]
            : ref(at)
    )
}

/**
 * Adds the items of a sequence to `out`, scheduled from `pos`. Returns the
 * time the last of its segments ends.
 */
export const compile = (
    entries: Entry[],
    defaults: any,
    out: Compiled,
    pos: Position,
    base = 0
): number => {
    const { labels_: labels, vals_: vals } = out
    let last = pos.e
    const at = (a: At | undefined) => resolveAt(a, pos, labels, out.end_, base)

    for (const { item_: item, at_, pause_ } of entries) {
        let start = at(at_ ?? item.at)
        let end = start
        if (typeof item === "function") {
            out.cbs_.push([start, item, pause_])
            continue
        }
        if (typeof item === "string" || item.name !== undefined) {
            labels.set(item.name ?? item, start)
            continue
        }
        if (!Array.isArray(item)) {
            // A nested sequence or timeline plays as one segment.
            const inner = { s: start, e: start }
            end = item.sequence
                ? compile(
                      item.sequence.map(toEntry),
                      defaults,
                      out,
                      inner,
                      start
                  )
                : compile(item.entries_(), item.d_(), out, inner, start)
        } else {
            // Indexes, not destructuring, which runs slowly in cold code.
            let subject = item[0]
            let keyframes = item[1]
            let options = item[2]
            if (typeof subject === "function") {
                if (!Array.isArray(keyframes)) {
                    options = keyframes
                    keyframes = [0, 1]
                }
                if (!(item as any).value_) {
                    ;(item as any).value_ = motionValue(keyframes[0])
                    ;(item as any).value_.on("change", subject)
                }
                subject = (item as any).value_
            }
            options ||= {}
            const transition = { ...defaults, ...options }
            end = start = at(at_ ?? options.at)
            const isValue = isMotionValue(subject)
            const subjects: any[] = (
                subject == null
                    ? []
                    : isValue ||
                      !(typeof subject === "string" || "length" in subject)
                    ? [subject]
                    : resolveElements(subject)
            ).filter(Boolean)
            const target = isValue ? { "": keyframes } : keyframes
            const total = subjects.length

            for (let i = 0; i < total; i++) {
                const owner = isValue
                    ? { getValue: () => subject }
                    : getOwner(subjects[i])
                for (const key in target) {
                    const valueTransition: any =
                        getValueTransition(transition, key) || {}
                    let {
                        delay = 0,
                        duration,
                        ease,
                        times,
                        type,
                        repeat = 0,
                    } = valueTransition
                    const v = target[key]
                    const k: any[] = Array.isArray(v) ? [...v] : [null, v]
                    k.length < 2 && k.unshift(null)
                    const count = k.length

                    if (
                        typeof type === "function" ||
                        inferTransitionType(valueTransition) === "spring"
                    ) {
                        if (process.env.NODE_ENV !== "production") {
                            invariant(
                                count < 3,
                                `Only two keyframes currently supported with spring and inertia animations. Trying to animate ${k}.`,
                                "spring-two-frames"
                            )
                        }
                        // A spring plays as an easing over its own duration.
                        const generator = (
                            typeof type === "function" ? type : spring
                        )({
                            ...valueTransition,
                            duration: duration && duration * 1000,
                            keyframes: [0, 100],
                        })
                        const ms = getGeneratorDuration(generator)
                        duration = ms / 1000
                        ease = (p: number) => generator.next(ms * p).value / 100
                    }
                    duration ??= 0.3
                    ease ??= "easeOut"
                    if (typeof delay === "function") delay = delay(i, total)
                    if (process.env.NODE_ENV !== "production") {
                        invariant(
                            repeat < 20,
                            "Repeat count too high, must be less than 20",
                            "repeat-count-high"
                        )
                    }
                    repeat < 20 || (repeat = 0)
                    const from = start + delay
                    end = max(end, from + duration * (repeat + 1))
                    // Reduced motion moves positional values at once.
                    transition.reduceMotion &&
                        transformProps.has(key) &&
                        owner.current?.nodeType &&
                        (duration = 0)

                    const pts: Point[] = []
                    for (let r = 0; r <= repeat; r++) {
                        for (let j = 0; j < count; j++) {
                            pts.push([
                                from +
                                    (r + (times ? times[j] : j / (count - 1))) *
                                        duration,
                                k[j],
                                j
                                    ? isEasingArray(ease)
                                        ? ease[j - 1]
                                        : ease
                                    : linear,
                            ])
                        }
                    }

                    const value = owner.getValue(
                        key,
                        owner.latestValues?.[key] ?? null
                    )
                    let track = vals.get(value)!
                    track ||
                        vals.set(
                            value,
                            (track = {
                                owner_: owner,
                                key_: key,
                                pts_: [],
                                t_: {},
                            })
                        )
                    for (const option in valueTransition) {
                        // Leaves out other values' transitions, the
                        // segment's own timing and `at`.
                        typeof valueTransition[option] !== "object" &&
                            !segmentOptions.test(option) &&
                            (track.t_[option] = valueTransition[option])
                    }

                    /**
                     * The segment replaces what the value did while it
                     * plays, and starts from where the value was.
                     */
                    const first = pts[0][0]
                    const lastTime = pts[pts.length - 1][0]
                    const points = track.pts_
                    let n = points.length
                    let prev = null
                    if (!n || points[n - 1][0] <= first) {
                        // After every earlier point (the usual case).
                        if (n) prev = points[n - 1][1]
                        while (n && points[n - 1][0] >= first) n--
                        points.length = n
                        pts[0][1] ??= prev
                        points.push(...pts)
                    } else {
                        for (const p of points) p[0] <= first && (prev = p[1])
                        pts[0][1] ??= prev
                        track.pts_ = points
                            .filter((p) => p[0] < first || p[0] > lastTime)
                            .concat(pts)
                            .sort((a, b) => a[0] - b[0])
                    }
                }
            }
        }
        pos.s = start
        last = max(last, (pos.e = end))
        out.end_ = max(out.end_, last)
    }
    return last
}

export const toEntry = (item: any): Entry => ({ item_: item })
