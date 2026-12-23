import { resolveVisualElement } from "../../layout/visual-element"
import type { IProjectionNode } from "../../projection/node/types"
import { visualElementStore } from "../../render/store"
import type { VisualElement } from "../../render/VisualElement"
import type { VisualElementDragControls } from "./component"

/**
 * An element drag() was called with, and what releases the projection node
 * it was given, once it has one. Each call has its own controls, and all of
 * an element's follow its node.
 */
interface Dragged {
    element: HTMLElement
    controls?: VisualElementDragControls
    release?: VoidFunction
}

/**
 * animateLayout() registers `create` the first time it runs, so elements
 * drag() is called with later join the shared layout projection tree (e.g.
 * as the parent of a layout child). Those it was called with before then
 * have no projection node, and wait in `pending` to be given one.
 */
export const layoutProjection: {
    create?: (element: HTMLElement) => [IProjectionNode, VoidFunction]
    pending: Set<Dragged>
} = { pending: /* @__PURE__ */ new Set() }

/**
 * Measure layout even when not animating it, as constraints and layout-shift
 * correction are computed from it.
 */
const alwaysMeasure = (node: IProjectionNode) =>
    node.setOptions({ alwaysMeasureLayout: true })

/**
 * Give an element a node in the shared layout projection tree.
 */
export const projectDragged = (dragged: Dragged) => {
    const [node, release] = layoutProjection.create!(dragged.element)
    alwaysMeasure(node)
    dragged.release = release
    dragged.controls?.followProjection()
}

/**
 * Get the node that renders an element for drag(), and a record of it to
 * release with releaseDragged(). An element with a projection node, from
 * its `motion` component or animateLayout(), keeps it.
 */
export const acquireDragNode = (
    element: HTMLElement
): [VisualElement<HTMLElement>, Dragged?] => {
    const owned = visualElementStore.get(element)

    /**
     * A VisualElement can outlive its node (e.g. an unmounted `motion`
     * component's), so only reuse a node that's still mounted.
     */
    if (owned?.projection?.instance) {
        alwaysMeasure(owned.projection)
        return [owned as VisualElement<HTMLElement>]
    }

    const { create, pending } = layoutProjection
    const visualElement = resolveVisualElement(element)
    const dragged: Dragged = { element }
    create ? projectDragged(dragged) : pending.add(dragged)
    visualElement.current || visualElement.mount(element)

    return [visualElement, dragged]
}

export const releaseDragged = (dragged: Dragged) => {
    layoutProjection.pending.delete(dragged)
    dragged.release?.()
}
