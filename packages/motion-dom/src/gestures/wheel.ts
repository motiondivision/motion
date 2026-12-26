import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
import { addToScope } from "../scope/active"
import type { MotionValue } from "../value"
import { holdValue } from "../value/hold"
import type { Pages } from "../value/paginate"
import { scaleValue, type GestureDistance } from "../value/scale-value"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"
import { applyConstraints } from "./drag/utils/constraints"
import { isPoseLayout, type PoseLayout } from "../pose/pose"
import { wheelPose } from "../pose/wheel-pose"

/**
 * @public
 */
export interface WheelOptions {
    /**
     * The value horizontal scrolling moves. A mouse wheel scrolls
     * horizontally with shift held.
     */
    x?: MotionValue<number>

    /**
     * The value vertical scrolling moves, if there's no `x`.
     */
    y?: MotionValue<number>

    /**
     * How far, in pixels, scrolled content moves to change the value by
     * `1`, as drag's `distance` is for the pointer. Defaults to `1`,
     * which moves a pixel value, like `x`, with the content. Pages that
     * follow the content are `-viewport.offsetWidth`.
     */
    distance?: GestureDistance

    /**
     * For `paginate()`'s pages, how far, in pixels, a gesture scrolls
     * before it swipes to the next or previous page. Defaults to `100`.
     */
    swipeThreshold?: number

    /**
     * How long, in milliseconds, after the last wheel event a gesture
     * ends. A value it moved is then released to come to rest. Defaults
     * to `150`.
     */
    idle?: number

    /**
     * How much a decelerating trackpad's scroll must speed up again to
     * count towards a new gesture. Defaults to `2`.
     */
    jitterThreshold?: number

    /**
     * The transition the value comes to rest with.
     */
    transition?: ValueAnimationTransition
}

const lineHeight = 16

type Direction = 1 | -1

/**
 * Move a value with the mouse wheel or trackpad, as content scrolled by
 * it. Only scrolling along the value's axis moves it, so a horizontal
 * carousel leaves vertical scrolling to the page.
 *
 * ```javascript
 * wheel(viewport, { x: pages, distance: () => -viewport.offsetWidth })
 * ```
 *
 * The wheel holds the value as it moves it, and releases it once
 * scrolling stops, to come to rest on its resting points from `snap()`.
 *
 * For `paginate()`'s pages, a gesture that scrolls past `swipeThreshold`
 * swipes one page with `next()` or `prev()`. A trackpad's momentum after
 * a swipe is the same gesture, so it moves nothing. A change of
 * direction, or a scroll that speeds up again, starts a new gesture.
 *
 * @public
 */
export function wheel(
    layout: PoseLayout,
    options?: Omit<WheelOptions, "x" | "y" | "distance"> & {
        listenOn?: ElementOrSelector
    }
): VoidFunction
export function wheel(
    elementOrSelector: ElementOrSelector,
    options: WheelOptions
): VoidFunction
export function wheel(
    elementOrSelector: ElementOrSelector | PoseLayout,
    options: WheelOptions = {}
): VoidFunction {
    if (isPoseLayout(elementOrSelector)) {
        return wheelPose(elementOrSelector, options)
    }
    return wheelValue(elementOrSelector, options)
}

export function wheelValue(
    elementOrSelector: ElementOrSelector,
    {
        x,
        y,
        distance = 1,
        swipeThreshold = 100,
        idle = 150,
        jitterThreshold = 2,
        transition = { type: "spring", visualDuration: 0.35, bounce: 0 },
    }: WheelOptions
): VoidFunction {
    const axis = x ? "x" : "y"
    const value = (x || y)!
    const view = scaleValue(value, distance)
    const pages = (value as Pages).next ? (value as Pages) : undefined
    const owner = {}

    let state: "idle" | "wheeling" | "swiping" = "idle"

    /**
     * The pixels scrolled in this gesture. Past swipeThreshold, it swipes.
     */
    let accumulator = 0
    let swipeDirection: Direction = 1
    let hasSwiped = false

    /**
     * To tell a trackpad's momentum from a new gesture: the last delta,
     * whether deltas are slowing, and how many in a row sped up.
     */
    let lastDelta = 0
    let isDecelerating = false
    let accelerationCount = 0

    let origin = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const isHeld = () => value.holder === owner

    /**
     * Let go of the value, and animate it to rest unless it's swiping
     * or another gesture took it over.
     */
    const release = (settle: boolean) => {
        /**
         * Another gesture, like a drag, took it over, and may have
         * released it since.
         */
        if (!isHeld()) return
        holdValue(value, owner, false)
        if (!settle) return

        animateSingleValue(value, value.get(), {
            ...transition,
            velocity: value.getVelocity(),
        })

        /**
         * It starts where the wheel stretched it, so it isn't stretched
         * again on its way back.
         */
        if (value.limits) value.limits.free = value.animation
    }

    /**
     * Move the value by `delta` pixels.
     */
    const move = (delta: number) => {
        if (!isHeld()) {
            /**
             * Hold first: stopping can write the value, which mustn't
             * start it settling.
             */
            holdValue(value, owner, true)
            view.stop()
            origin = view.get()
        }

        origin += delta
        const limits = view.limits
        view.updateAndNotify(
            limits
                ? applyConstraints(origin, limits, {
                      min: limits.elastic,
                      max: limits.elastic,
                  })
                : origin
        )
    }

    /**
     * Swipe a page, in the direction scrolled.
     */
    const swipe = (delta: number, total: number) => {
        state = "swiping"
        hasSwiped = true
        swipeDirection = Math.sign(total) as Direction

        isDecelerating = false
        accelerationCount = 0
        lastDelta = Math.abs(delta)
        accumulator = (Math.abs(total) % swipeThreshold) * swipeDirection

        isHeld() && release(false)

        /**
         * The value moves by pixels / distance, so it's forward when
         * they share a sign.
         */
        const d = typeof distance === "function" ? distance() : distance
        Math.sign(total) === Math.sign(d) ? pages!.next() : pages!.prev()
    }

    const startGesture = (delta: number) => {
        if (pages && !hasSwiped && Math.abs(delta) >= swipeThreshold) {
            swipe(delta, delta)
        } else {
            state = "wheeling"
            accumulator = delta
            move(delta)
        }
    }

    const onWheel = (event: WheelEvent) => {
        const isX = axis === "x" && !event.shiftKey
        const primary = isX ? event.deltaX : event.deltaY
        const across = isX ? event.deltaY : event.deltaX
        if (axis === "y" && event.shiftKey) return

        /**
         * Leave Ctrl+wheel, and a trackpad's pinch, to browser zoom, and
         * scrolling across the value's axis to the page.
         */
        if (event.ctrlKey || Math.abs(primary) < Math.abs(across)) return
        event.preventDefault()

        /**
         * Leave a value another gesture holds, like one being dragged.
         */
        if (value.holder && !isHeld()) return

        const delta =
            -(event.deltaMode === 1 ? primary * lineHeight : primary)
        if (!delta) return

        clearTimeout(timer)
        timer = setTimeout(() => {
            const wasWheeling = state === "wheeling"
            state = "idle"
            hasSwiped = false
            accumulator = 0
            wasWheeling && release(true)
        }, idle)

        const direction = Math.sign(delta) as Direction

        if (state === "idle") {
            startGesture(delta)
        } else if (state === "wheeling") {
            const total = accumulator + delta
            if (pages && !hasSwiped && Math.abs(total) >= swipeThreshold) {
                swipe(delta, total)
            } else {
                accumulator = total
                move(delta)
            }
        } else {
            const deltaAbs = Math.abs(delta)
            let isMomentumChange = false

            if (lastDelta > 0) {
                const deltaDiff = deltaAbs - lastDelta
                if (deltaDiff < 0) isDecelerating = true

                if (isDecelerating && deltaDiff > jitterThreshold) {
                    accelerationCount++
                    if (accelerationCount > 2) isMomentumChange = true
                } else {
                    accelerationCount = 0
                }
            }

            if (direction !== swipeDirection || isMomentumChange) {
                hasSwiped = false
                startGesture(delta)
            } else {
                lastDelta = deltaAbs
            }
        }
    }

    const elements = resolveElements(elementOrSelector)
    elements.forEach((element) =>
        element.addEventListener("wheel", onWheel as EventListener, {
            passive: false,
        })
    )

    return addToScope(() => {
        clearTimeout(timer)
        release(false)
        elements.forEach((element) =>
            element.removeEventListener("wheel", onWheel as EventListener)
        )
    })
}
