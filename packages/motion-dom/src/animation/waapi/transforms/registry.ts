import type { MotionValue } from "../../../value"

/**
 * The independent transform (x, scale, rotate etc) animations running on
 * each element, composed into one hardware-accelerated `transform`.
 *
 * Kept apart from the group itself so renderers and projection can tell a
 * group about outside changes without importing the animation code.
 */
export interface TransformGroupHooks {
    /**
     * A transform value may have been set by something other than one of
     * the group's animations.
     * @internal
     */
    check_(): void

    /**
     * Hand every animation in the group back to the main thread, with
     * up-to-date values, e.g. before layout is measured. Returns true if
     * this wrote the element's transform. If it can return, it moves back
     * to the compositor when it next builds.
     * @internal
     */
    demote_(canReturn?: boolean): true | void

    /**
     * Rebuild or retime the WAAPI animation.
     * @internal
     */
    schedule_(needsBuild: boolean): void

    /**
     * Whether it's on a native scroll timeline. Only the compositor moves
     * it with the scroll, so it's never held on the main thread.
     * @internal
     */
    isScrolling_?: boolean
}

export const transformGroups = new WeakMap<object, TransformGroupHooks>()

/**
 * Set to markRepaint when the first transform could be held, so a
 * renderer can count repaints without importing the frame loop.
 */
export const repaintHook: {
    mark?: (element: object, value?: MotionValue) => void
} = {}
