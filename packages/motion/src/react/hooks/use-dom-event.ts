import { type RefObject, useEffect } from "react"

/**
 * Listens to `eventName` on the element in `ref` while the component is
 * mounted.
 */
export const useDomEvent = (
    ref: RefObject<EventTarget | null>,
    eventName: string,
    handler?: EventListener,
    options?: AddEventListenerOptions
) => {
    useEffect(() => {
        const element = ref.current
        if (handler && element) {
            element.addEventListener(eventName, handler, options)
            return () =>
                element.removeEventListener(eventName, handler, options)
        }
    }, [ref, eventName, handler, options])
}
