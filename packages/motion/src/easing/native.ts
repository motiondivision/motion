import type { Easing, EasingFunction } from "../animation/types"
import { supportsFlags } from "../animation/waapi/supports"
import { anticipate, backInOut, circInOut } from "./named"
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
 * cubic bezier (or the nearest one), as Motion has always mapped them.
 */
const nativeEasings: { [name: string]: string } = {
    linear: "linear",
    ease: "ease",
    easeIn: "ease-in",
    easeOut: "ease-out",
    easeInOut: "ease-in-out",
    circIn: "cubic-bezier(0, 0.65, 0.55, 1)",
    circOut: "cubic-bezier(0.55, 0, 1, 0.45)",
    backIn: "cubic-bezier(0.31, 0.01, 0.66, -0.59)",
    backOut: "cubic-bezier(0.33, 1.53, 0.69, 0.99)",
}

/**
 * Named easings no cubic bezier matches: sampled into linear().
 */
const sampledEasings: { [name: string]: EasingFunction } = {
    anticipate,
    backInOut,
    circInOut,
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
    if (typeof easing === "string") easing = sampledEasings[easing] || easing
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
