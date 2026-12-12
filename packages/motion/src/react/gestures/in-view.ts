import type { VisualElement } from "../../render/VisualElement"
import { inView } from "../../viewport/in-view"
import { setActive } from "./utils"

/**
 * `whileInView`, `onViewportEnter` and `onViewportLeave`, with the
 * `viewport` options (`root`, `margin`, `amount`, `once`). Observers are
 * shared with every `inView` of the same options.
 */
export const InViewGesture = (ve: VisualElement) => {
    let stop: VoidFunction | undefined
    let prev: unknown[] = []
    let hasEntered = false

    const update = () => {
        const { viewport = {} } = ve.getProps()
        const { root, margin, amount, once } = viewport
        const element = ve.current as Element | null
        const options = [element, root?.current, margin, amount, once]
        if (!element || options.every((value, i) => value === prev[i])) return
        prev = options

        /**
         * A ref to an ancestor is attached after this element's effects
         * ran: observe once it is.
         */
        if (root && !root.current) return queueMicrotask(update)

        stop?.()
        stop =
            once && hasEntered
                ? undefined
                : inView(
                      element,
                      (_, entry) => {
                          hasEntered = true
                          setActive(ve, "whileInView", true)
                          ve.getProps().onViewportEnter?.(entry)
                          return once
                              ? undefined
                              : (leave) => {
                                    setActive(ve, "whileInView", false)
                                    ve.getProps().onViewportLeave?.(leave)
                                }
                      },
                      { root: root?.current, margin, amount }
                  )
    }

    return {
        update,
        unmount: () => stop?.(),
    }
}
