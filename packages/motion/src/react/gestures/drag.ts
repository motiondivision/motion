import {
    createDragControls,
    elementDragControls,
} from "../../gestures/drag/controls"
import type { VisualElement } from "../../render/VisualElement"
import type { DragControls } from "./drag-controls"

/**
 * `drag` and its options and handlers (`dragConstraints`, `onDragEnd`,
 * `_dragX`...): the drag gesture of `drag()`, with its options read from
 * the latest props. A `dragControls` prop can start it from elsewhere.
 * Turning `drag` off mid-gesture ends the gesture as a release.
 */
export const DragGesture = (ve: VisualElement) => {
    const controls = createDragControls(ve, () => ve.getProps())
    let removeListeners: VoidFunction | undefined
    let unsubscribe: VoidFunction | undefined
    let dragControls: DragControls | undefined

    return {
        mount: () => {
            elementDragControls.set(ve, controls)
            removeListeners = controls.addListeners_()
        },
        update: () => {
            const props = ve.getProps()
            if (props.dragControls !== dragControls) {
                unsubscribe?.()
                dragControls = props.dragControls
                unsubscribe = dragControls?.subscribe_(controls)
            }
            !props.drag && controls.isDragging && controls.end_()
        },
        unmount: () => {
            unsubscribe?.()
            removeListeners?.()
            controls.stop_()
            elementDragControls.delete(ve)
        },
    }
}
