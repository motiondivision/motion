import type { DynamicOption } from "../types"
import type { VisualElement } from "../../render/VisualElement"

/**
 * Children in document order. Sorting compares DOM positions, which is slow
 * with many siblings, so children that ask in the same task share one order.
 * It's dropped straight after, and when a parent dispatches a variant, as
 * elements can move.
 */
export const childOrders = /* @__PURE__ */ new WeakMap<
    Set<VisualElement>,
    VisualElement[]
>()

export function calcChildStagger(
    children: Set<VisualElement>,
    child: VisualElement,
    delayChildren?: number | DynamicOption<number>,
    staggerChildren: number = 0,
    staggerDirection: number = 1
): number {
    const isFunction = typeof delayChildren === "function"

    /**
     * Without a stagger, no delay depends on the child's place, so the
     * children aren't sorted.
     */
    if (!isFunction && !staggerChildren) return 0

    const numChildren = children.size
    let order = childOrders.get(children)
    let index = order?.length === numChildren ? order.indexOf(child) : -1

    /**
     * Children can mount and unmount between two that ask.
     */
    if (index < 0) {
        order = Array.from(children).sort((a, b) => a.sortNodePosition(b))
        childOrders.set(children, order)
        queueMicrotask(() => childOrders.delete(children))
        index = order.indexOf(child)
    }

    return isFunction
        ? delayChildren(index, numChildren)
        : staggerDirection === 1
        ? index * staggerChildren
        : (numChildren - 1 - index) * staggerChildren
}
