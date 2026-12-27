import { motionValue, MotionValue } from "."
import { sources } from "./hold"

/**
 * How far, in pixels, a gesture moves to change a value by `1`. A number,
 * or a function that measures it as each gesture starts.
 */
export type GestureDistance = number | (() => number)

/**
 * A view of `value` in the pixels a gesture moves, so the gesture keeps
 * its own physics (thresholds, elastic, inertia) in pixels. Writes reach
 * `value` divided by `distance`, and its limits, resting points and
 * holds pass through. `distance` is measured again with each gesture,
 * as the gesture stops the value.
 */
export function scaleValue(
    value: MotionValue<number>,
    distance: GestureDistance
): MotionValue<number> {
    const measure = () =>
        typeof distance === "function" ? distance() : distance
    let d = measure()

    const view = motionValue(0)
    /**
     * A distance of zero (nothing moves on screen) can't map pixels back
     * to the value, so those writes are dropped.
     */
    const write = (v: number) => {
        const next = v / d
        Number.isFinite(next) && value.updateAndNotify(next)
    }

    view.get = () => value.get() * d
    view.getVelocity = () => value.getVelocity() * d
    view.updateAndNotify = write
    view.attach(write, () => {})

    const stop = view.stop.bind(view)
    view.stop = () => {
        d = measure()
        stop()
        value.stop()
    }

    /**
     * The view's animations, like a drag's throw, are also the value's,
     * so anything that stops the value (another gesture, an animation)
     * stops them, and the value reads as animating meanwhile.
     */
    const run = view.run.bind(view)
    view.run = (startAnimation, onComplete) => {
        value.stop()
        run(startAnimation, () => {
            if (value.animation === animation) value.animation = undefined
            onComplete?.()
        })
        const animation = view.animation
        value.animation = animation
    }

    sources.set(view, value)

    if (value.destination) {
        view.destination = (v) => value.destination!(v / d) * d
    }

    const limits = value.limits
    if (limits) {
        const edge = (low: boolean) => {
            const v = low === d > 0 ? limits.min : limits.max
            return v === undefined ? undefined : v * d
        }
        view.limits = {
            get min() {
                return edge(true)
            },
            get max() {
                return edge(false)
            },
            elastic: limits.elastic,
        }
    }

    return view
}
