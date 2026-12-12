import { bindToScope } from "../../scope/current"
import type { ElementOrSelector } from "../../utils/resolve-elements"
import { getVisualElement } from "../pan/visual-element"
import { setupGesture } from "../utils/setup"
import { createDragControls, elementDragControls } from "./controls"
import type { DragOptions, DragProps } from "./types"

const bind = (callback?: (...args: any[]) => any) =>
    callback && bindToScope(callback)

/**
 * Makes elements draggable: they follow the pointer through their `x` and
 * `y` values (or the given motion values), within optional constraints,
 * with inertia after release. Returns a function that removes the
 * gesture and restores the elements' styles.
 */
export const drag = (
    target: ElementOrSelector,
    {
        axis,
        x,
        y,
        constraints,
        elastic = 0.35,
        momentum,
        transition,
        snapToOrigin,
        directionLock,
        propagation,
        onStart,
        onMove,
        onEnd,
        onDirectionLock,
        onTransitionEnd,
        onMeasureConstraints,
    }: DragOptions = {}
): VoidFunction => {
    const [elements, { signal }, cancel] = setupGesture(target, {})
    const props: DragProps = {
        // With one motion value given, the other axis doesn't move
        drag: axis || (x && !y ? "x" : y && !x ? "y" : true),
        dragConstraints: constraints,
        dragElastic: elastic,
        dragMomentum: momentum,
        dragTransition: transition,
        dragSnapToOrigin: snapToOrigin,
        dragDirectionLock: directionLock,
        dragPropagation: propagation,
        onDragStart: bind(onStart),
        onDrag: bind(onMove),
        onDragEnd: bind(onEnd),
        onDirectionLock: bind(onDirectionLock),
        onDragTransitionEnd: bind(onTransitionEnd),
        onMeasureDragConstraints: onMeasureConstraints,
        _dragX: x,
        _dragY: y,
    }
    const touchAction =
        props.drag === true ? "none" : props.drag === "x" ? "pan-y" : "pan-x"

    elements.forEach((element: any) => {
        const visualElement = getVisualElement(element)
        const controls = createDragControls(visualElement, () => props)
        elementDragControls.set(visualElement, controls)
        const removeListeners = controls.addListeners_()

        const { style } = element
        const prevTouchAction = style.touchAction
        // WebKit only supports the prefixed property
        const prevUserSelect = style.userSelect
        const prevWebkitUserSelect = style.webkitUserSelect
        const prevDraggable = element.getAttribute("draggable")
        style.touchAction = touchAction
        style.userSelect = style.webkitUserSelect = "none"
        element.setAttribute("draggable", "false")

        signal!.addEventListener("abort", () => {
            controls.stop_()
            removeListeners()
            elementDragControls.get(visualElement) === controls &&
                elementDragControls.delete(visualElement)
            style.touchAction = prevTouchAction
            style.userSelect = prevUserSelect
            style.webkitUserSelect = prevWebkitUserSelect
            prevDraggable === null
                ? element.removeAttribute("draggable")
                : element.setAttribute("draggable", prevDraggable)
        })
    })

    return cancel
}
