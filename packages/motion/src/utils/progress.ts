/**
 * Progress of `value` from `from` to `to`, unclamped. 1 when the range is 0.
 */
export const progress = (from: number, to: number, value: number): number => {
    const range = to - from
    return range === 0 ? 1 : (value - from) / range
}
