import type { Easing, EasingFunction } from "../animation/types"
import { supportsFlags } from "../animation/waapi/supports"
import { isBezierDefinition } from "./utils"

export const cubicBezierAsString = ([a, b, c, d]: readonly number[]) =>
    `cubic-bezier(${a}, ${b}, ${c}, ${d})`

/**
 * Sample an easing function into a CSS linear() easing, one point per
 * `resolution` ms of `duration` (at least two points).
 */
export const generateLinearEasing = (
    easing: EasingFunction,
    duration: number,
    resolution = 10
): string => {
    const numPoints = Math.max(Math.round(duration / resolution), 2)
    let points = ""
    for (let i = 0; i < numPoints; i++) {
        points +=
            (i ? ", " : "") +
            Math.round(easing(i / (numPoints - 1)) * 10000) / 10000
    }
    return `linear(${points})`
}

let linearEasingSupport: boolean | undefined

/**
 * Whether WAAPI accepts linear() easings. `supportsFlags.linearEasing`
 * overrides the (lazy, cached) probe.
 */
export const supportsLinearEasing = (): boolean =>
    supportsFlags.linearEasing ??
    (linearEasingSupport ??= (() => {
        try {
            document
                .createElement("div")
                .animate({ opacity: 0 }, { easing: "linear(0, 1)" })
        } catch (e) {
            return false
        }
        return true
    })())

/**
 * Named easings as CSS easings. Curves without a CSS keyword use their
 * cubic bezier (or the nearest one).
 */
const nativeEasings: { [name: string]: string } = {
    linear: "linear",
    ease: "ease",
    easeIn: "ease-in",
    easeOut: "ease-out",
    easeInOut: "ease-in-out",
    circIn: "cubic-bezier(0.55, 0, 1, 0.45)",
    circOut: "cubic-bezier(0, 0.55, 0.45, 1)",
    circInOut: "cubic-bezier(0.85, 0, 0.15, 1)",
    backIn: "cubic-bezier(0.31, 0.01, 0.67, -0.53)",
    backOut: "cubic-bezier(0.33, 1.53, 0.69, 0.99)",
    backInOut: "cubic-bezier(0.68, -0.6, 0.32, 1.6)",
    anticipate: "cubic-bezier(0.6, -0.28, 0.3, 1)",
}

/**
 * A Motion easing -> a WAAPI easing string (or one per keyframe segment).
 * Easing functions become linear() where supported, else "ease-out".
 * Other strings (CSS easings) pass through.
 */
export function mapEasingToNativeEasing(
    easing: Easing | Easing[] | undefined,
    duration: number
): string | string[] | undefined {
    if (!easing) return
    if (typeof easing === "function") {
        return supportsLinearEasing()
            ? generateLinearEasing(easing, duration)
            : "ease-out"
    }
    if (isBezierDefinition(easing)) return cubicBezierAsString(easing)
    if (Array.isArray(easing)) {
        return easing.map(
            (e) =>
                (mapEasingToNativeEasing(e, duration) as string) || "ease-out"
        )
    }
    return nativeEasings[easing] || easing
}
