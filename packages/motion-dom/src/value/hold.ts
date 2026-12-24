import type { MotionValue } from "."

/**
 * The values that pixel views from scaleValue() show.
 */
export const sources = new WeakMap<MotionValue, MotionValue<number>>()

/**
 * Grab or let go of a value, for `owner`, a gesture. The first owner to
 * grab it holds it until it lets go: others can take it over by grabbing
 * it, and an owner that has lost it can't let it go.
 *
 * Returns whether `owner` holds it.
 */
export function holdValue(
    view: MotionValue,
    owner: unknown,
    held: boolean
): boolean {
    const value = sources.get(view) || view
    const was = value.holder
    if (held) {
        value.holder = owner
        !was && value.hold?.(true)
    } else if (was === owner) {
        value.holder = undefined
        value.hold?.(false)
    }
    return value.holder === owner
}
