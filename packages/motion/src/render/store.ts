import { releaseNode, RenderNode } from "./node"
import type { VisualElement } from "./VisualElement"

/**
 * The renderer of each element: its visual element once one is mounted,
 * otherwise the light render node that `styleEffect()` or `animate()`
 * created for it (which has no `scheduleRender`).
 */
export const visualElementStore = /* @__PURE__ */ new WeakMap<
    any,
    VisualElement | RenderNode
>()

/**
 * Releases the light node of `element`: its values are unbound and the
 * store forgets it, so the next animation reads the element again.
 * Visual elements are left alone.
 */
export const releaseElement = (element: Element) => {
    const entry: any = visualElementStore.get(element)
    if (entry && !entry.scheduleRender) {
        releaseNode(entry)
        visualElementStore.delete(element)
    }
}
