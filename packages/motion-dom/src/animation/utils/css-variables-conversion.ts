import { invariant, isNumericalString } from "motion-utils"
import { AnyResolvedKeyframe } from "../types"
import {
    CSSVariableToken,
    isCSSVariableToken,
    matchCSSVariable,
} from "./is-css-variable"

/**
 * Split a CSS variable into its case-sensitive name and optional fallback.
 *
 * ```
 * `var(--foo, #fff)` => [`--foo`, '#fff']
 * ```
 */
export function parseCSSVariable(current: string) {
    const match = matchCSSVariable(current)
    return match ? [match[1], match[2]?.trim()] : [,]
}

const maxDepth = 4
export function getVariableValue(
    current: CSSVariableToken,
    element: Element,
    depth = 1
): AnyResolvedKeyframe | undefined {
    process.env.NODE_ENV !== "production" &&
        invariant(
            depth <= maxDepth,
            `Max CSS variable fallback depth detected in property "${current}". This may indicate a circular fallback dependency.`,
            "max-css-var-depth"
        )

    const [token, fallback] = parseCSSVariable(current)

    // No CSS variable detected
    if (!token) return

    // Attempt to read this CSS variable off the element
    const resolved = window.getComputedStyle(element).getPropertyValue(token)

    if (resolved) {
        const trimmed = resolved.trim()
        return isNumericalString(trimmed) ? parseFloat(trimmed) : trimmed
    }

    return isCSSVariableToken(fallback)
        ? getVariableValue(fallback, element, depth + 1)
        : fallback
}
