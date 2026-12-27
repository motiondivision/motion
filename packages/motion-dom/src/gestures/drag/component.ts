import { animateMotionValue } from "../../animation/interfaces/motion-value"
import type { MotionNodeOptions } from "../../node/types"
import type { VisualElement } from "../../render/VisualElement"
import { BaseDragControls, type ReleaseAxis } from "./VisualElementDragControls"

/**
 * A component shares its release animation with other property animations.
 * Keep that dependency here so drag() can use a numeric driver on its own.
 */
export const releaseAxis: ReleaseAxis = (
    axis,
    value,
    transition,
    element,
    target = 0
) =>
    value.start(
        animateMotionValue(axis, value, target, transition, element, false)
    )

export class VisualElementDragControls extends BaseDragControls {
    constructor(
        visualElement: VisualElement<HTMLElement>,
        readProps?: () => MotionNodeOptions
    ) {
        super(visualElement, releaseAxis, readProps)
    }
}
