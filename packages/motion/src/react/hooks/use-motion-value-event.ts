import { useRef } from "react"
import type { MotionValue, MotionValueEventCallbacks } from "../../value/index"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

/**
 * Listens to `event` of `value` while the component is mounted. The
 * latest `callback` is the one called.
 */
export const useMotionValueEvent = <
    V,
    E extends keyof MotionValueEventCallbacks<V>
>(
    value: MotionValue<V>,
    event: E,
    callback: MotionValueEventCallbacks<V>[E]
) => {
    const latest = useRef(callback)
    latest.current = callback
    useIsomorphicLayoutEffect(
        () =>
            value.on(event, ((v: V) =>
                (latest.current as (v: V) => void)(v)) as any),
        [value, event]
    )
}
