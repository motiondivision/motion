import { supportPlayback } from "../playback"
import { animateMotionValue } from "./motion-value"
import { animateTarget } from "./visual-element-target"

/**
 * `animateTarget()` and `animateMotionValue()` for callers outside the
 * library, which get the animations and so their controls. Components
 * use them as they are.
 */
export const animateTargetWithPlayback: typeof animateTarget = (...args) => (
    supportPlayback(), animateTarget(...args)
)

export const animateMotionValueWithPlayback: typeof animateMotionValue = (
    ...args
) => (supportPlayback(), animateMotionValue(...args))
