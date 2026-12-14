import {
    ReactElement,
    useCallback,
    useEffect,
    useId,
    useInsertionEffect,
    useMemo,
    useRef,
} from "react"
import { PresenceContext } from "../../context/PresenceContext"
import type {
    PresenceContextProps,
    PresenceLayout,
    VariantLabels,
} from "../../types"
import { useConstant } from "../../utils/use-constant"
import { PopChild } from "./PopChild"

export interface PresenceChildProps {
    children: ReactElement
    isPresent: boolean
    onExitComplete?: () => void
    initial?: false | VariantLabels
    custom?: any
    presenceAffectsLayout?: boolean
    mode?: "sync" | "wait" | "popLayout"
    anchorX?: "left" | "right"
    anchorY?: "top" | "bottom"
    root?: HTMLElement | ShadowRoot
    /** The layout nodes of its `AnimatePresence`. */
    layout_?: PresenceLayout
}

/**
 * Provides `PresenceContext` to one child. While `isPresent` is false, the
 * descendants that registered (motion components with exit animations,
 * `usePresence` users) run their exits; once all have reported back (at
 * once if none registered), `onExitComplete` is called, once per exit.
 * In `popLayout` mode the child is taken out of the layout while it exits.
 */
export const PresenceChild = ({
    children,
    isPresent,
    onExitComplete,
    initial,
    custom,
    mode,
    anchorX,
    anchorY,
    root,
    layout_,
}: PresenceChildProps) => {
    const id = useId()
    /**
     * Registered descendants: id -> whether its exit is complete.
     */
    const children_ = useConstant(() => new Map<string | number, boolean>())
    const elements = useConstant(
        () => new Map<string | number, () => Element | null>()
    )
    const state = useRef({ isPresent, isDone_: false, onExitComplete })
    const latest = state.current

    /**
     * Commit-phase bookkeeping: a render React discards must not change
     * the exit state. Insertion effects run before any descendant's
     * layout effects, so children see the committed state.
     */
    useInsertionEffect(() => {
        latest.onExitComplete = onExitComplete
        if (latest.isPresent !== isPresent) {
            latest.isPresent = isPresent
            latest.isDone_ = false
            for (const key of children_.keys()) children_.set(key, false)
        }
    })

    const checkComplete = useCallback(() => {
        if (latest.isPresent || latest.isDone_) return
        for (const isComplete of children_.values()) if (!isComplete) return
        latest.isDone_ = true
        latest.onExitComplete?.()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const childExitComplete = useCallback((childId: string | number) => {
        if (latest.isPresent || !children_.has(childId)) return
        children_.set(childId, true)
        checkComplete()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const register = useCallback(
        (childId: string | number, element?: () => Element | null) => {
            children_.set(childId, false)
            element && elements.set(childId, element)
            return () => {
                children_.delete(childId)
                elements.delete(childId)
                checkComplete()
            }
            // eslint-disable-next-line react-hooks/exhaustive-deps
        },
        []
    )

    /**
     * The outermost registered element: the first, in document order, that
     * no other one contains.
     */
    const getElement = () => {
        let found: Element | null | undefined
        elements.forEach((get) => {
            const element = get()
            if (
                element &&
                (!found ||
                    element.contains(found) ||
                    (!found.contains(element) &&
                        found.compareDocumentPosition(element) & 2))
            ) {
                found = element
            }
        })
        return found
    }

    const context = useMemo<PresenceContextProps>(
        () => ({
            id,
            isPresent,
            initial,
            custom,
            onExitComplete: childExitComplete,
            register,
            layout_,
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [isPresent, custom]
    )

    useEffect(() => {
        if (!isPresent) checkComplete()
    }, [isPresent])

    return (
        <PresenceContext.Provider value={context}>
            {mode === "popLayout" ? (
                <PopChild
                    isPresent={isPresent}
                    anchorX={anchorX}
                    anchorY={anchorY}
                    root={root}
                    getElement={getElement}
                >
                    {children}
                </PopChild>
            ) : (
                children
            )}
        </PresenceContext.Provider>
    )
}
