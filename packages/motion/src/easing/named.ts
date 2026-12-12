import type { EasingFunction } from "../animation/types"
import { clamp } from "../utils/clamp"
import { noop } from "../utils/noop"
import { cubicBezier } from "./cubic-bezier"
import { mirrorEasing, reverseEasing } from "./modifiers"

export const linear: EasingFunction = noop

export const easeIn = /* @__PURE__ */ cubicBezier(0.42, 0, 1, 1)
export const easeOut = /* @__PURE__ */ cubicBezier(0, 0, 0.58, 1)
export const easeInOut = /* @__PURE__ */ cubicBezier(0.42, 0, 0.58, 1)

export const circIn: EasingFunction = (p) =>
    1 - Math.sqrt(Math.max(0, 1 - p * p))
export const circOut = /* @__PURE__ */ reverseEasing(circIn)
export const circInOut = /* @__PURE__ */ mirrorEasing(circIn)

export const backOut = /* @__PURE__ */ cubicBezier(0.33, 1.53, 0.69, 0.99)
export const backIn = /* @__PURE__ */ reverseEasing(backOut)
export const backInOut = /* @__PURE__ */ mirrorEasing(backIn)

/**
 * Pulls back like backIn for the first half, then shoots forward and
 * decelerates exponentially into exactly 1.
 */
export const anticipate: EasingFunction = (p) =>
    (p *= 2) < 1
        ? 0.5 * backIn(p)
        : 0.5 + (0.5 * (1 - 2 ** (10 - 10 * p))) / (1 - 2 ** -10)

/**
 * CSS steps(): "end" (jump-end) or "start" (jump-start).
 */
export const steps =
    (numSteps: number, direction: "start" | "end" = "end"): EasingFunction =>
    (p) =>
        clamp(
            0,
            1,
            direction === "end"
                ? Math.floor(Math.min(p, 0.999) * numSteps) / numSteps
                : Math.ceil(Math.max(p, 0.001) * numSteps) / numSteps
        )
