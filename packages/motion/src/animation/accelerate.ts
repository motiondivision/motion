import type { AnimationPlaybackControls, ValueAnimationOptions } from "./types"

/**
 * Where hybrid `animate()` installs the WAAPI path on first use, so the JS
 * engine (`animateMotionValue`, `JSAnimation`) carries no WAAPI code.
 */
export const accelerator: {
    start_?: (
        options: ValueAnimationOptions
    ) => AnimationPlaybackControls | undefined
} = {}

/**
 * Starts the resolved animation on WAAPI when the value can run there, or
 * returns undefined to run it on the main thread.
 */
export const tryAccelerate = (
    options: ValueAnimationOptions
): AnimationPlaybackControls | undefined => accelerator.start_?.(options)
