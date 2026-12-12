import { type RefObject, useEffect, useRef, useState } from "react"
import { inView, type InViewOptions } from "../../viewport/in-view"

export interface UseInViewOptions
    extends Omit<InViewOptions, "root" | "amount"> {
    root?: RefObject<Element | null>
    amount?: "some" | "all" | number
    /** Stop observing once the element has entered. */
    once?: boolean
    /** The value until the element is measured. Default false. */
    initial?: boolean
}

interface InViewState {
    element_?: Element | null
    root_?: Element | null
    key_?: string
    stop_?: VoidFunction
    hasEntered_?: boolean
    isMounted_?: boolean
    isInView_: boolean
}

/**
 * Whether the element in `ref` is in the viewport (or `root`). The
 * component renders again when that changes. The element is observed
 * again whenever the ref points to another one.
 */
export const useInView = (
    ref: RefObject<Element | null>,
    {
        root,
        margin,
        amount,
        once = false,
        initial = false,
    }: UseInViewOptions = {}
): boolean => {
    const [isInView, setInView] = useState(initial)
    const state = useRef<InViewState>({ isInView_: initial }).current
    const set = (value: boolean) =>
        value !== state.isInView_ && setInView((state.isInView_ = value))

    useEffect(() => {
        const element = ref.current
        const rootElement = root?.current
        const key = margin + "|" + amount
        if (
            element === state.element_ &&
            rootElement === state.root_ &&
            key === state.key_
        ) {
            return
        }
        state.stop_?.()
        state.stop_ = undefined
        const isDone = once && state.hasEntered_
        // A removed or replaced element is measured again from scratch.
        state.element_ === undefined || isDone || set(initial)
        state.element_ = element
        state.root_ = rootElement
        state.key_ = key
        if (!element || isDone) return
        state.stop_ = inView(
            element,
            () => {
                state.hasEntered_ = true
                set(true)
                return once ? undefined : () => set(false)
            },
            { root: rootElement || undefined, margin, amount }
        )
    })

    useEffect(() => {
        state.isMounted_ = true
        return () => {
            state.isMounted_ = false
            const stop = () => {
                if (!state.isMounted_) {
                    state.stop_?.()
                    state.stop_ = state.element_ = undefined
                }
            }
            /**
             * An element still in the ref is a Strict Mode remount, which
             * follows at once: it keeps the observation (and the shared
             * observer). An unmounted element has left the ref.
             */
            ref.current ? queueMicrotask(stop) : stop()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return isInView
}
