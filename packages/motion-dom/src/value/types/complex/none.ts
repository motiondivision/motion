import type { ComplexValueInfo } from "."

/**
 * A mask starts opaque, other colors start transparent. Keep divisors
 * intact so `calc(100% / 2)` becomes `calc(0% / 2)`, avoiding division by zero.
 */
export function getNoneValues(
    { values, split }: ComplexValueInfo,
    alpha: 0 | 1
) {
    return values.map((value, i) => {
        if (typeof value === "number") {
            return split[i].trim().endsWith("/") ? value : 0
        }
        return typeof value === "object" ? { ...value, alpha } : value
    })
}
