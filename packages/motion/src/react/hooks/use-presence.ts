import { useCallback, useContext, useEffect, useId } from "react"
import { PresenceContext } from "../context/PresenceContext"

type SafeToRemove = () => void

/**
 * `[isPresent, safeToRemove]`. While the component is in a child that
 * `AnimatePresence` is removing, `isPresent` is false and the child stays
 * until `safeToRemove()` is called. Outside `AnimatePresence`:
 * `[true, null]`.
 *
 * With `subscribe` false, the component doesn't hold the exit back.
 */
export const usePresence = (
    subscribe = true
): [true, null] | [boolean, SafeToRemove | null] => {
    const context = useContext(PresenceContext)
    const id = useId()

    useEffect(() => {
        if (subscribe) return context?.register(id)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [subscribe])

    const safeToRemove = useCallback(
        () => subscribe && context?.onExitComplete?.(id),
        [id, context, subscribe]
    )

    return context && !context.isPresent ? [false, safeToRemove] : [true, null]
}

/**
 * False while the component is in a child that `AnimatePresence` is
 * removing, true otherwise.
 */
export const useIsPresent = (): boolean => {
    const context = useContext(PresenceContext)
    return context === null || context.isPresent
}

/**
 * The `custom` value of the nearest `AnimatePresence`.
 */
export const usePresenceData = (): any => useContext(PresenceContext)?.custom
