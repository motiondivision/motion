import { isEasingArray } from "../../easing/utils"
import { spring } from "../../generators/spring"
import { getGeneratorDuration } from "../../generators/utils"
import { transformProps } from "../../render/transform-props"
import { invariant, warning } from "../../utils/errors"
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

const linear = "linear"

/**
 * The motion value a progress callback segment animates, kept for its
 * segment so a rebuilt timeline animates the same one.
 */
const progressValues = /* @__PURE__ */ new WeakMap<object, MotionValue>()

/**
 * The time (seconds) an `at` refers to: a number (relative to `base`),
 * "+n"/"-n" after the previous segment's end, "<" or "<+n" from its start,
 * a label (optionally with an offset), "start" or "end".
 */
export const resolveAt = (
    at: At | undefined,
    pos: Position,
    labels: Map<string, number>,
    end: number,
    base = 0
): number => {
    let t = pos.e
    if (typeof at === "number") {
        t = base + at
    } else if (typeof at === "string") {
        const ref = (name: string): number =>
            name === "<"
                ? pos.s
                : !name
                ? pos.e
                : labels.get(name) ??
                  (name === "end"
                      ? end
                      : name === "start"
                      ? base
                      : (warning(false, `Label "${name}" not found`), pos.e))
        const m = /^(.*?)([+-][\d.]+)$/.exec(at)
        const name = m?.[1]
        t =
            m &&
            !labels.has(at) &&
            (labels.has(name!) || /^(<|end|start|)$/.test(name!))
                ? ref(name!) + +m[2]
                : ref(at)
    }
    return Math.max(0, t)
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
    const { labels_: labels } = out
    let last = pos.e
    const at = (a: At | undefined) => resolveAt(a, pos, labels, out.end_, base)

    for (const { item_: item, at_, pause_ } of entries) {
        if (typeof item === "function") {
            out.cbs_.push([at(at_), item, pause_])
        } else if (typeof item === "string" || item.name !== undefined) {
            labels.set(item.name ?? item, at(at_ ?? item.at))
        } else if (!Array.isArray(item)) {
            // A nested sequence or timeline plays as one segment.
            const start = at(at_ ?? item.at)
            const inner = { s: start, e: start }
            const end = item.sequence
                ? compile(
                      item.sequence.map(toEntry),
                      defaults,
                      out,
                      inner,
                      start
                  )
                : compile(item.entries_(), item.d_(), out, inner, start)
            pos.s = start
            last = Math.max(last, (pos.e = end))
        } else {
            let [subject, keyframes, options] = item
            if (typeof subject === "function") {
                if (!Array.isArray(keyframes)) {
                    options = keyframes
                    keyframes = [0, 1]
                }
                let value = progressValues.get(item)
                if (!value) {
                    progressValues.set(
                        item,
                        (value = motionValue(keyframes[0]))
                    )
                    value.on("change", subject)
                }
                subject = value
            }
            options ||= {}
            const transition = { ...defaults, ...options }
            const start = at(at_ ?? options.at)
            let end = start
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
                        repeatType,
                        repeatDelay = 0,
                        ...rest
                    } = valueTransition
                    const v = target[key]
                    const k: any[] = Array.isArray(v) ? [...v] : [null, v]
                    if (k.length < 2) k.unshift(null)

                    if (
                        typeof type === "function" ||
                        inferTransitionType(valueTransition) === "spring"
                    ) {
                        if (process.env.NODE_ENV !== "production") {
                            invariant(
                                k.length < 3,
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
                    if (!(repeat < 20)) repeat = 0

                    const from = start + delay
                    end = Math.max(
                        end,
                        from + duration * (repeat + 1) + repeatDelay * repeat
                    )
                    // Reduced motion moves positional values at once.
                    if (
                        transition.reduceMotion &&
                        transformProps.has(key) &&
                        owner.current?.nodeType
                    ) {
                        duration = 0
                    }

                    const count = k.length
                    const pts: Point[] = []
                    for (let r = 0; r <= repeat; r++) {
                        const t = from + r * (duration + repeatDelay)
                        const flip =
                            r & 1 && repeatType && repeatType !== "loop"
                        // Hold the last keyframe through the repeat delay.
                        r && pts.push([t, pts[pts.length - 1][1], linear])
                        for (let j = 0; j < count; j++) {
                            const index = flip ? count - 1 - j : j
                            pts.push([
                                t +
                                    (times ? times[j] : j / (count - 1)) *
                                        duration,
                                k[index],
                                j
                                    ? isEasingArray(ease)
                                        ? ease[(flip ? index : j) - 1]
                                        : ease
                                    : linear,
                            ])
                        }
                    }

                    const value = owner.getValue(
                        key,
                        owner.latestValues?.[key] ?? null
                    )
                    let track = out.vals_.get(value)
                    if (!track) {
                        out.vals_.set(
                            value,
                            (track = {
                                owner_: owner,
                                key_: key,
                                pts_: [],
                                t_: {},
                            })
                        )
                    }
                    for (const option in rest) {
                        const o = rest[option]
                        // Leaves out other values' transitions and `at`.
                        if (typeof o !== "object" && option !== "at") {
                            track.t_[option] = o
                        }
                    }

                    /**
                     * The segment replaces what the value did while it
                     * plays, and starts from where the value was.
                     */
                    const first = pts[0][0]
                    const lastTime = pts[pts.length - 1][0]
                    let prev = null
                    for (const p of track.pts_) if (p[0] <= first) prev = p[1]
                    pts[0][1] ??= prev
                    track.pts_ = track.pts_
                        .filter((p) => p[0] < first || p[0] > lastTime)
                        .concat(pts)
                        .sort((a, b) => a[0] - b[0])
                }
            }
            pos.s = start
            last = Math.max(last, (pos.e = end))
        }
        out.end_ = Math.max(out.end_, last)
    }
    return last
}

export const toEntry = (item: any): Entry => ({ item_: item })
