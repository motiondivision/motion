import { releaseNode, RenderNode } from "./node"
import { visualElementStore } from "./store"
import type { VisualElement } from "./VisualElement"

/**
 * Hands the light node of `element` over to `visualElement`: every value
 * the node holds is added to the visual element (animations keep running
 * on them), the node stops writing, and the store points to the visual
 * element. Does nothing if the element has no light node.
 */
export const adoptElement = (
    element: Element,
    visualElement: VisualElement
) => {
    const node = visualElementStore.get(element) as RenderNode | undefined
    if (node && !(node as any).scheduleRender) {
        const values = new Map(node.values)
        releaseNode(node)
        values.forEach((value, key) => visualElement.addValue(key, value))
        visualElementStore.set(element, visualElement)
    }
}
