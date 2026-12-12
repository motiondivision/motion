import type { BezierDefinition, Easing } from "../animation/types"

export const isBezierDefinition = (
    easing: unknown
): easing is BezierDefinition =>
    Array.isArray(easing) && typeof easing[0] === "number"

export const isEasingArray = (ease: unknown): ease is Easing[] =>
    Array.isArray(ease) && typeof ease[0] !== "number"
