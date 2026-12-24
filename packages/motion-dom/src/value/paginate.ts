import { clamp, invariant, SubscriptionManager } from "motion-utils"
import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
import type { MotionValueEventCallbacks } from "."
import { MotionValue } from "."
import { constrainValue } from "./constrain-value"

/**
 * @public
 */
export interface PaginateOptions {
    /**
     * How many pages there are. Pages are numbered from `0` to
     * `count - 1`. Can be left out for a value from `constrain()`, whose
     * `max` sets it.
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

    readonly count: number

    /**
     * Animate to the page after `target`, and return it. Called twice,
     * it moves two pages. Does nothing while `held`.
     */
    next(transition?: ValueAnimationTransition): number

    /**
     * Animate to the page before `target`, and return it.
     */
    prev(transition?: ValueAnimationTransition): number

    /**
     * Animate to a page, and return it.
     */
    goTo(index: number, transition?: ValueAnimationTransition): number

    /**
     * The page a value sent towards `position` comes to rest on. It
     * reads nothing else and moves nothing.
     */
    resolve(position: number): number

    on(eventName: "target", callback: (index: number) => void): VoidFunction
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
 * pages.on("target", (index) => updateDots(index))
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
    let value: MotionValue<number>

    if (typeof position === "number") {
        invariant(
            count !== undefined,
            "paginate(number) needs a count, like paginate(0, { count: 11 })."
        )
        value = constrainValue(position, { min: 0, max: count! - 1, elastic })
    } else {
        value = position
        const max = value.limits?.max
        count ??= max === undefined ? undefined : max + 1

        invariant(
            count !== undefined,
            "paginate(value) needs a value from constrain() with a max, or a count."
        )
        invariant(
            (value.limits?.min ?? 0) === 0 &&
                (max === undefined || max === count! - 1),
            `paginate(): count ${count} disagrees with constrain()'s min ${value.limits?.min} and max ${max}. Pages run from 0 to count - 1, so give one: the limits, or the count.`
        )
    }

    const pages = value as unknown as Pages & {
        target: number
        held: boolean
        count: number
    }
    const last = count! - 1
    const rest = value.destination || Math.round
    const resolve = (v: number) => clamp(0, last, rest(clamp(0, last, v)))

    const targetEvents = new SubscriptionManager<(index: number) => void>()
    const heldEvents = new SubscriptionManager<(held: boolean) => void>()

    const setTarget = (index: number) => {
        if (index === pages.target) return
        pages.target = index
        targetEvents.notify(index)
    }

    pages.count = count!
    pages.target = resolve(value.get())
    pages.held = false
    pages.resolve = resolve

    /**
     * Every animation and gesture release aims here, so it's where
     * the target is recorded.
     */
    pages.destination = (v) => {
        const index = resolve(v)
        setTarget(index)
        return index
    }

    const holdValue = value.hold
    pages.hold = (held) => {
        holdValue?.(held)
        if (held === pages.held) return
        pages.held = held
        heldEvents.notify(held)
    }

    pages.goTo = (index, options = transition) => {
        if (pages.held) return pages.target
        animateSingleValue(pages, index, options)
        return pages.target
    }
    pages.next = (options) => pages.goTo(pages.target + 1, options)
    pages.prev = (options) => pages.goTo(pages.target - 1, options)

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
