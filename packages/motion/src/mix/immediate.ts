/**
 * For values that can't be blended: the second value from the start.
 */
export const mixImmediate =
    <T>(a: T, b: T) =>
    (p: number): T =>
        p > 0 ? b : a
