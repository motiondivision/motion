import { createDragMeasureNode, type VisualElement } from "motion-dom"
import { DragGesture } from "../../gestures/drag"
import type { MotionProps } from "../types"
import { drag } from "./drag"
import { FeaturePackages } from "./types"

/**
 * Gives a draggable element a node that only measures it, for its layout
 * and constraints, when it has no projection node.
 */
const DragProjectionNode = {
    create(visualElement: VisualElement<HTMLElement>, props: MotionProps) {
        if (!visualElement.projection && (props.drag || props.dragControls)) {
            createDragMeasureNode(
                visualElement,
                visualElement.current || undefined
            )
        }
    },
}

/**
 * Pan and drag, without the layout projection system.
 */
export const dragMeasure: FeaturePackages = /* @__PURE__ */ Object.assign(
    {},
    drag,
    {
        drag: {
            Feature: DragGesture,
            ProjectionNode: DragProjectionNode,
        },
    }
)
