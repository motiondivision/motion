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
    /** What is observed: element, root and options. */
    observed_?: unknown[]
    stop_?: VoidFunction
    hasEntered_?: boolean
    isMounted_?: boolean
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
    const state = useRef<InViewState>({}).current

    useEffect(() => {
        const element = ref.current
        const observed = [element, root?.current, margin, amount]
        const prev = state.observed_
        if (prev && observed.every((v, i) => v === prev[i])) return
        state.stop_?.()
        state.stop_ = undefined
        state.observed_ = observed
        const isDone = once && state.hasEntered_
        if (isDone) return
        // A removed or replaced element is measured again from scratch.
        prev && setInView(initial)
        if (element) {
            state.stop_ = inView(
                element,
                () => {
                    state.hasEntered_ = true
                    setInView(true)
                    return once ? undefined : () => setInView(false)
                },
                { root: root?.current || undefined, margin, amount }
            )
        }
    })

    useEffect(() => {
        state.isMounted_ = true
        return () => {
            state.isMounted_ = false
            const stop = () => {
                if (!state.isMounted_) {
                    state.stop_?.()
                    state.stop_ = state.observed_ = undefined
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
