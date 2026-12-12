import { useContext, useSyncExternalStore } from "react"
import { MotionConfigContext } from "../context/MotionConfigContext"

/**
 * A new query each call: each subscriber owns its `onchange` slot, and a
 * `matchMedia` added later (tests, polyfills) is picked up.
 */
const query = (): Partial<MediaQueryList> =>
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") || {}

/**
 * The device's reduced motion setting, read now (false without
 * `matchMedia`).
 */
export const prefersReducedMotion = (): boolean => !!query().matches

/**
 * True when the device has the reduced motion setting on. Re-renders when
 * the setting changes. `null` on the server and while hydrating.
 */
export const useReducedMotion = (): boolean | null =>
    useSyncExternalStore(
        (onChange) => {
            const q = query()
            q.onchange = onChange
            return () => (q.onchange = null)
        },
        prefersReducedMotion,
        () => null
    )

/**
 * Whether reduced motion applies under the nearest `MotionConfig`:
 * `"always"` -> true, `"never"` -> false, `"user"` -> the device setting.
 */
export const useReducedMotionConfig = (): boolean | null => {
    const device = useReducedMotion()
    const { reducedMotion } = useContext(MotionConfigContext)
    return reducedMotion === "never"
        ? false
        : reducedMotion === "always" || device
}
