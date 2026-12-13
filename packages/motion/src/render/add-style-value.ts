import type { MotionValue } from "../value"
import { syncHidden, type RenderNode } from "./node"

/**
 * Binds `value` to the element's `key` through its render node: the node
 * tracks the value and writes it to the element when it changes
 * (transforms into `transform`, CSS variables with `setProperty`, other
 * values with their default unit). Returns a function that unbinds it.
 */
export const addStyleValue = (
    _element: Element,
    node: RenderNode,
    key: string,
    value: MotionValue
): VoidFunction => {
    const unbind = node.set(key, value)
    node.writable_.add(key)
    syncHidden(node)
    return unbind
}
