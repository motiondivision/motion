import { addToScope } from "../../scope/current"
import { resolveElements } from "../../utils/resolve-elements"
import type { EventOptions, GestureTarget } from "../types"

/**
 * Resolves a gesture's targets and creates the listener options shared by
 * all its listeners. Aborting `signal` (the returned cancel function, also
 * collected by the active scope) removes every listener at once.
 */
export const setupGesture = (
    target: GestureTarget,
    options: EventOptions
): [EventTarget[], AddEventListenerOptions, VoidFunction] => {
    const controller = new AbortController()
    return [
        // window and document are event targets, not elements
        (target as any)?.addEventListener && !(target as any).tagName
            ? [target as EventTarget]
            : resolveElements(target as any),
        { passive: options.passive !== false, signal: controller.signal },
        addToScope(() => controller.abort()),
    ]
}

/**
 * Whether `child` is `parent` or inside it. window contains everything;
 * nothing but window contains a target that isn't a node (window itself).
 */
export const isInside = (parent: any, child: any) =>
    !parent.contains || (!!child?.nodeType && parent.contains(child))
