import { adoptElement } from "../render/adopt-element"
import { HTMLVisualElement } from "../render/HTMLVisualElement"
import { visualElementStore } from "../render/store"
import type { VisualElement } from "../render/VisualElement"
import { releaseLayer } from "./budget"
import { deactivate, writeProjection } from "./frame"
import { leaveStack, ProjectionNode, setLead, setParent } from "./node"

export const layoutNodes = /* @__PURE__ */ new WeakMap<
    Element,
    ProjectionNode
>()

/**
 * The projection node of `element`, created if needed with `ve` or the
 * element's visual element (one is created and mounted if it only has a
 * light node or none, taking over the light node's values). The node
 * writes its projection each time the visual element renders.
 */
export const getLayoutNode = (
    element: HTMLElement,
    ve?: VisualElement
): ProjectionNode => {
    let node = layoutNodes.get(element)
    if (!node) {
        let owns: boolean | undefined
        if (!ve) {
            ve = visualElementStore.get(element) as VisualElement
            if (!ve?.scheduleRender) {
                ve = new HTMLVisualElement({
                    props: {},
                    visualState: { latestValues: {} },
                })
                adoptElement(element, ve)
                ve.mount(element)
                owns = true
            }
        }
        const created: ProjectionNode = (node = new ProjectionNode(
            element,
            ve,
            ve.on("Render", () => writeProjection(created))
        ))
        node.ownsVe_ = owns
        ve.projection = node
        layoutNodes.set(element, node)
    }
    return node
}

/**
 * Sets the node's parent to the node of its nearest ancestor element.
 */
export const findParent = (node: ProjectionNode) => {
    let element = node.element_.parentElement
    let parent: ProjectionNode | undefined
    while (element && !(parent = layoutNodes.get(element))) {
        element = element.parentElement
    }
    setParent(node, parent)
}

/**
 * Forgets a node: it leaves its stack and the tree, its projection is
 * removed from the element if still in the document, and the visual
 * element created for it is unmounted. A node that was put back in the
 * document to fade out is removed from it.
 */
export const disposeNode = (node: ProjectionNode) => {
    const { element_: element, ve_: ve } = node
    layoutNodes.get(element) === node && layoutNodes.delete(element)
    leaveStack(node)
    setParent(node)
    setLead(node)
    node.children_.forEach((child) => {
        child.rel_ = false
        setParent(child)
    })
    node.follows_.forEach((follow) => setLead(follow))
    releaseLayer(node)
    deactivate(node)
    node.track_ = node.fadeTrack_ = undefined
    node.fade_ = node.hidden_ = 0
    if (node.exit_) element.remove()
    else if (element.isConnected) {
        node.projecting_ = false
        writeProjection(node)
    }
    node.off_()
    if (node.ownsVe_) ve.unmount()
    else if (ve.projection === node) ve.projection = undefined
}
