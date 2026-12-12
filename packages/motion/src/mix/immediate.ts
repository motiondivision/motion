/**
 * For values that can't be blended: the first value until halfway, then
 * the second.
 */
export const mixImmediate =
    <T>(a: T, b: T) =>
    (p: number): T =>
        p < 0.5 ? a : b
