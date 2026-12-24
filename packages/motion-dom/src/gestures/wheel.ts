import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
import type { MotionValue } from "../value"
import { holdValue } from "../value/hold"
import { scaleValue, type GestureDistance } from "../value/scale-value"
import { resolveElements, type ElementOrSelector } from "../utils/resolve-elements"
import { applyConstraints } from "./drag/utils/constraints"

/**
 * @public
 */
export interface WheelOptions {
    /**
     * The value horizontal scrolling moves.
     */
    x?: MotionValue<number>

    /**
     * The value vertical scrolling moves.
     */
    y?: MotionValue<number>

    /**
     * How far, in pixels, scrolling moves to change the value by `1`.
     * Negative moves it against the scroll, as content that scrolls with
     * the wheel does. Defaults to `-1`, which moves pixel values as a
     * scrolled page moves.
     */
    distance?: GestureDistance

    /**
     * How long, in milliseconds, scrolling stops before the value is
     * released to come to rest. Defaults to `120`.
     */
    idle?: number

    /**
     * The transition the value comes to rest with.
     */
    transition?: ValueAnimationTransition
}

const lineHeight = 16

/**
 * Move a value with the mouse wheel or trackpad, as content scrolled by
 * it. The wheel holds the value while scrolling and releases it after
 * `idle`, when it comes to rest on its resting points from `snap()` or
 * `paginate()`. A trackpad's own momentum keeps scrolling until then.
 *
 * ```javascript
 * wheel(viewport, { x: pages, distance: () => -viewport.offsetWidth })
 * ```
 *
 * Only scrolling along a value's axis moves it, so a horizontal carousel
 * leaves vertical scrolling to the page.
 *
 * @public
 */
export function wheel(
    elementOrSelector: ElementOrSelector,
    {
        x,
        y,
        distance = -1,
        idle = 120,
        transition = { type: "spring", visualDuration: 0.35, bounce: 0 },
    }: WheelOptions
): VoidFunction {
    const axes = (
        [
            [x, "deltaX"],
            [y, "deltaY"],
        ] as const
    ).filter(([value]) => value) as [MotionValue<number>, "deltaX" | "deltaY"][]

    const views = axes.map(([value]) => scaleValue(value, distance))
    const origins: number[] = []
    let held = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const owner = {}

    const release = () => {
        held = false
        axes.forEach(([value]) => {
            /**
             * Another gesture, like a drag, took it over.
             */
            if (!holdValue(value, owner, false) && value.holder) return
            animateSingleValue(value, value.get(), {
                ...transition,
                velocity: value.getVelocity(),
            })

            /**
             * It starts where the wheel stretched it, so it isn't
             * stretched again on its way back.
             */
            if (value.limits) value.limits.free = value.animation
        })
    }

    const onWheel = (event: WheelEvent) => {
        const scale = event.deltaMode === 1 ? lineHeight : 1
        const moves = axes.map(([, key]) => event[key] * scale)
        const across = Math.abs(event.deltaX) > Math.abs(event.deltaY)

        /**
         * Leave scrolling across the value's axis to the page.
         */
        const isAlong = axes.some(
            ([, key], i) => moves[i] && across === (key === "deltaX")
        )
        if (!isAlong) return
        event.preventDefault()

        /**
         * Leave a value another gesture holds, like one being dragged.
         */
        if (axes.some(([value]) => value.holder && value.holder !== owner)) {
            held = false
            clearTimeout(timer)
            return
        }

        if (!held) {
            held = true
            views.forEach((view, i) => {
                view.stop()
                origins[i] = view.get()
                holdValue(axes[i][0], owner, true)
            })
        }

        views.forEach((view, i) => {
            origins[i] -= moves[i]
            const limits = view.limits
            view.updateAndNotify(
                limits
                    ? applyConstraints(origins[i], limits, {
                          min: limits.elastic,
                          max: limits.elastic,
                      })
                    : origins[i]
            )
        })

        clearTimeout(timer)
        timer = setTimeout(release, idle)
    }

    const elements = resolveElements(elementOrSelector)
    elements.forEach((element) =>
        element.addEventListener("wheel", onWheel as EventListener, {
            passive: false,
        })
    )

    return () => {
        clearTimeout(timer)
        elements.forEach((element) =>
            element.removeEventListener("wheel", onWheel as EventListener)
        )
    }
}
