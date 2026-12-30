import {
    ElementOrSelector,
    resolveElements,
} from "../../utils/resolve-elements"
import { addToScope } from "../../scope/active"
import { EventOptions } from "../types"

export function setupGesture(
    elementOrSelector: ElementOrSelector,
    options: EventOptions
): [Element[], AddEventListenerOptions, VoidFunction] {
    const elements = resolveElements(elementOrSelector)

    const gestureAbortController = new AbortController()

    const eventOptions = {
        passive: true,
        ...options,
        signal: gestureAbortController.signal,
    }

    /**
     * Abort with a reason. Without one, the browser makes a DOMException and
     * captures a stack trace for it, which costs more than the rest of
     * unmounting an element.
     */
    const cancel = addToScope(() => gestureAbortController.abort(0))

    return [elements, eventOptions, cancel]
}
