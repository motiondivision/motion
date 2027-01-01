import { resolveVisualElement } from "../../layout/visual-element"
import type { IProjectionNode } from "../../projection/node/types"
import { visualElementStore } from "../../render/store"
import type { VisualElement } from "../../render/VisualElement"
import type { VisualElementDragControls } from "./component"

/**
 * An element drag() was called with, the controls of each call, and what
 * releases the projection node they share, once it has one.
 */
interface Dragged {
    element: HTMLElement
    controls: Set<VisualElementDragControls>
    release?: VoidFunction
}

/**
 * animateLayout() registers `create` the first time it runs, so elements
 * drag() is called with later join the shared layout projection tree (e.g.
 * as the parent of a layout child). Those in `dragged` before then have no
 * projection node, and are given one.
 */
export const layoutProjection: {
    create?: (element: HTMLElement) => [IProjectionNode, VoidFunction]
    dragged: Map<HTMLElement, Dragged>
} = { dragged: /* @__PURE__ */ new Map() }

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
    /**
     * An element that's since been given a node, e.g. by a `motion`
     * component once LazyMotion loads layout, keeps it.
     */
    const owned = visualElementStore.get(dragged.element)?.projection
    if (owned?.instance) {
        alwaysMeasure(owned)
    } else {
        const [node, release] = layoutProjection.create!(dragged.element)
        alwaysMeasure(node)
        dragged.release = release
    }
    dragged.controls.forEach((controls) => controls.followProjection())
}

/**
 * Get the node that renders an element for drag(), and a record of it to
 * add the drag's controls to, and to release with releaseDragged(). An
 * element with a projection node, from its `motion` component or
 * animateLayout(), keeps it.
 */
export const acquireDragNode = (
    element: HTMLElement
): [VisualElement<HTMLElement>, Dragged?] => {
    const { create, dragged } = layoutProjection
    const owned = visualElementStore.get(element)
    let record = dragged.get(element)

    /**
     * A VisualElement can outlive its node (e.g. an unmounted `motion`
     * component's), so only reuse a node that's still mounted.
     */
    if (owned?.projection?.instance) {
        alwaysMeasure(owned.projection)
        return [owned as VisualElement<HTMLElement>, record]
    }

    const visualElement = resolveVisualElement(element)
    if (!record) {
        dragged.set(element, (record = { element, controls: new Set() }))
    }
    create && projectDragged(record)
    visualElement.current || visualElement.mount(element)

    return [visualElement, record]
}

/**
 * The last drag of an element to stop releases its projection node.
 */
export const releaseDragged = (
    { element, controls, release }: Dragged,
    stopped: VisualElementDragControls
) => {
    if (controls.delete(stopped) && !controls.size) {
        layoutProjection.dragged.delete(element)
        release?.()
    }
}
