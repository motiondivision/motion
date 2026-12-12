import type { EasingFunction } from "../animation/types"

/** Turns an ease-in into an ease-out. */
export const reverseEasing =
    (easing: EasingFunction): EasingFunction =>
    (p) =>
        1 - easing(1 - p)

/** Turns an ease-in into an ease-in-out. */
export const mirrorEasing =
    (easing: EasingFunction): EasingFunction =>
    (p) =>
        p <= 0.5 ? easing(2 * p) / 2 : (2 - easing(2 * (1 - p))) / 2
