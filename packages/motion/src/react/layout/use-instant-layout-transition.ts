import { useCallback } from "react"
import { layoutState } from "./state"

/**
 * Returns a function that makes the next layout change of the tree happen
 * without animation, then calls its callback (which usually sets state).
 */
export const useInstantLayoutTransition = () =>
    useCallback((callback?: VoidFunction) => {
        layoutState.instant_ = true
        callback?.()
    }, [])

/**
 * Returns a function that stops every layout animation and removes every
 * projection: elements are shown at their layout.
 */
export const useResetProjection = () =>
    useCallback(() => layoutState.reset_?.(), [])
