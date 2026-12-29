import type { ComplexValueInfo } from "."

/**
 * A mask starts opaque, other colors start transparent. Keep divisors
 * intact so `calc(100% / 2)` becomes `calc(0% / 2)`, avoiding division by zero.
 */
export function getNoneValues(
    { values, split }: ComplexValueInfo,
    alpha: 0 | 1
) {
    let before = ""
    return values.map((value, i) => {
        before += split[i]
        if (typeof value === "number") {
            // Outside brackets, a slash separates position from size.
            return /\/\s*(\([^)]*)?$/.test(before) &&
                before.split("(").length > before.split(")").length
                ? value
                : 0
        }
        return typeof value === "object" ? { ...value, alpha } : value
    })
}
