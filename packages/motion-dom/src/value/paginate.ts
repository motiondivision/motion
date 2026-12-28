import { clamp, invariant, SubscriptionManager } from "motion-utils"
import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
import type { MotionValueEventCallbacks } from "."
import { MotionValue } from "."
import { constrainValue } from "./constrain-value"
import { snapPoints } from "./snap-value"

/**
 * @public
 */
export interface PaginateOptions {
    /**
     * How many pages there are. `paginate(number)` numbers them from `0`
     * to `count - 1`. For a value, pages are its resting points from
     * `snap()` (every whole number without it), from its `constrain()`
     * `min` (or `0`) to its `max`, and the count can be left out.
     */
    count?: number

    /**
     * How far past the first and last page the value stretches, as
     * `constrain()`'s `elastic`. Only for `paginate(number)`. Defaults to
     * `true`.
     */
    elastic?: boolean | number

    /**
     * The transition of `next()`, `prev()` and `goTo()`.
     */
    transition?: ValueAnimationTransition
}

/**
 * A `MotionValue` of the position in pages, from `paginate()`.
 *
 * @public
 */
export interface Pages extends MotionValue<number> {
    /**
     * The page the value is coming to rest on. It changes when an
     * animation or gesture release starts, not while a gesture holds the
     * value.
     */
    readonly target: number

    /**
     * Whether a gesture holds the value.
     */
    readonly held: boolean

    /**
     * The count of pages: the resting points `goTo()` indexes.
     */
    readonly count: number

    /**
     * Where each page rests, in order. `[0, 1, …, count - 1]` for
     * `paginate(0, { count })`; `[2, 3, 5]` for a value from
     * `constrain()` with `min: 1, max: 6` and `snap()` points
     * `[0, 2, 3, 5, 7]`.
     */
    readonly stops: readonly number[]

    /**
     * The index of `target` in `stops`.
     */
    readonly index: number

    /**
     * Animate to the page after `target`, and return it. Called twice,
     * it moves two pages, even where pages are spaced unevenly, like
     * `snap(range, [2, 3, 5])`. Does nothing while `held`.
     */
    next(transition?: ValueAnimationTransition): number

    /**
     * Animate to the page before `target`, and return it.
     */
    prev(transition?: ValueAnimationTransition): number

    /**
     * Animate to the page at an index into `stops`, and return where it
     * rests.
     */
    goTo(index: number, transition?: ValueAnimationTransition): number

    /**
     * Where a value sent towards `position` comes to rest. It reads
     * nothing else and moves nothing.
     */
    resolve(position: number): number

    /**
     * Change the count of pages, for `paginate(number, { count })`. Used
     * by `layout.items()` when a collection's membership changes.
     */
    recount?(count: number): void

    on(eventName: "target", callback: (target: number) => void): VoidFunction
    on(eventName: "held", callback: (held: boolean) => void): VoidFunction
    on<EventName extends keyof MotionValueEventCallbacks<number>>(
        eventName: EventName,
        callback: MotionValueEventCallbacks<number>[EventName]
    ): VoidFunction
}

const defaultTransition: ValueAnimationTransition = {
    type: "spring",
    visualDuration: 0.4,
    bounce: 0,
}

/**
 * Pages to move between with gestures, buttons and `animate()`, which all
 * share the same destination rules. Each gesture keeps its own physics.
 *
 * ```javascript
 * const pages = paginate(0, { count: 11 })
 *
 * drag(viewport, { axis: "x", x: pages, distance: () => -viewport.offsetWidth })
 * styleEffect(track, { x: transformValue(() => -pages.get() * viewport.offsetWidth) })
 *
 * pages.on("target", () => updateDots(pages.index))
 * next.onclick = () => pages.next()
 * ```
 *
 * `paginate(0, { count: 11 })` is short for:
 *
 * ```javascript
 * const range = constrain(0, { min: 0, max: 10, elastic: true })
 * const position = snap(range, 1)
 * const pages = paginate(position)
 * ```
 *
 * @public
 */
export function paginate(
    position: number | MotionValue<number>,
    {
        count,
        elastic = true,
        transition = defaultTransition,
    }: PaginateOptions = {}
): Pages {
    const value =
        typeof position === "number"
            ? (invariant(
                  count !== undefined,
                  "paginate(number) needs a count, like paginate(0, { count: 11 })."
              ),
              constrainValue(position, { min: 0, max: count! - 1, elastic }))
            : position

    const points = snapPoints.get(value)
    const list = Array.isArray(points) && points
    const step = typeof points === "number" ? Math.abs(points) : 1
    const first = value.limits?.min ?? (list ? Math.min(...list) : 0)
    let last = NaN
    let resolve = (v: number) => v
    let stops: number[] = []
    const rest = value.destination || Math.round

    /**
     * Every page in order, so next() and prev() step to the page beside
     * the target, however unevenly pages are spaced. A snap() function
     * is sampled finely to find its resting points.
     */
    const measure = (count?: number) => {
        last =
            value.limits?.max ??
            (list
                ? Math.max(...list)
                : count === undefined
                ? NaN
                : first + (count - 1) * step)

        invariant(
            last === last,
            "paginate(value) needs a value from constrain() with a max, or a count."
        )

        resolve = (v: number) =>
            clamp(first, last, rest(clamp(first, last, v))) || 0

        stops = list
            ? [...new Set(list)]
                  .filter((p) => p >= first && p <= last)
                  .sort((a, b) => a - b)
            : []
        if (!list) {
            const increment =
                (typeof points === "function" ? (last - first) / 1000 : step) ||
                1
            for (let v = first; v <= last + increment / 2; v += increment) {
                const stop = resolve(v)
                if (stop !== stops[stops.length - 1]) stops.push(stop)
            }
        }

        invariant(
            stops.length > 0,
            `paginate(): snap() has no resting points from ${first} to ${last}, the limits from constrain().`
        )
        invariant(
            count === undefined || count === stops.length,
            `paginate(): count ${count} disagrees with the ${stops.length} resting points from ${first} to ${last} that constrain() and snap() give. Give one: the limits, or the count.`
        )
    }
    measure(count)

    const pages = value as unknown as Pages & {
        target: number
        held: boolean
        count: number
        stops: number[]
        index: number
    }

    const targetEvents = new SubscriptionManager<(target: number) => void>()
    const heldEvents = new SubscriptionManager<(held: boolean) => void>()

    const setTarget = (position: number) => {
        if (position === pages.target) return
        pages.target = position
        pages.index = stops.indexOf(position)
        targetEvents.notify(position)
    }

    pages.count = stops.length
    pages.stops = stops
    setTarget(resolve(value.get()))
    pages.held = false
    pages.resolve = (v) => resolve(v)

    /**
     * A collection that gains or loses items changes the count of pages
     * made by `paginate(number, { count })`. The value keeps its position,
     * within the new limits.
     */
    if (typeof position === "number") {
        pages.recount = (next) => {
            value.limits!.max = Math.max(0, next - 1)
            measure(Math.max(1, next))
            pages.count = next ? stops.length : 0
            pages.stops = stops
            pages.target = NaN
            const v = value.get()
            if (v > last && !pages.held) value.jump(last)
            setTarget(resolve(value.get()))
        }
    }

    /**
     * Every animation and gesture release aims here, so it's where
     * the target is recorded.
     */
    pages.destination = (v) => {
        const index = resolve(v)
        setTarget(index)
        return index
    }

    pages.hold = (held) => {
        if (held === pages.held) return
        pages.held = held
        heldEvents.notify(held)
    }

    const aim = (position: number, options = transition) => {
        if (!pages.held) animateSingleValue(pages, position, options)
        return pages.target
    }
    const beside = (direction: number) => {
        const { target } = pages
        const ahead = stops.filter((s) => (s - target) * direction > 0)
        return ahead.length
            ? ahead[direction > 0 ? 0 : ahead.length - 1]
            : target
    }
    pages.goTo = (index, options) =>
        aim(stops[clamp(0, stops.length - 1, Math.round(index))], options)
    pages.next = (options) => aim(beside(1), options)
    pages.prev = (options) => aim(beside(-1), options)

    const jump = pages.jump.bind(pages)
    pages.jump = (v, endAnimation) => {
        jump(v, endAnimation)
        setTarget(resolve(v))
    }

    const on = pages.on.bind(pages)
    pages.on = ((eventName: string, callback: any) =>
        eventName === "target"
            ? targetEvents.add(callback)
            : eventName === "held"
            ? heldEvents.add(callback)
            : on(eventName as any, callback)) as Pages["on"]

    return pages
}
