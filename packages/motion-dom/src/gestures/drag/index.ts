import type { BoundingBox, Point } from "motion-utils"
import { draggedElements } from "./dragged"
import { localPoint } from "../../pose/local"
import type { InertiaOptions } from "../../animation/types"
import { addPointerEvent } from "../../events/add-pointer-event"
import type { MotionNodeOptions } from "../../node/types"
import { visualElementStore } from "../../render/store"
import type { VisualElement } from "../../render/VisualElement"
import { activeScope, addToScope } from "../../scope/active"
import { motionValue, type MotionValue } from "../../value"
import { scaleValue, type GestureDistance } from "../../value/scale-value"
import {
    resolveElements,
    type ElementOrSelector,
} from "../../utils/resolve-elements"
import type { Constraints } from "../constrain"
import { acquireDragNode } from "./projection"
import type { DragConstraintsFunction, DragElastic, DragHandler } from "./types"
import { releaseAxis } from "./release"
import { BaseDragControls } from "./VisualElementDragControls"
import { isPoseLayout, type PoseLayout } from "../../pose/pose"
import { dragPose, type DragPoseOptions } from "../../pose/drag-pose"

/**
 * @public
 */
export interface DragOptions {
    /**
     * Restrict dragging to a single axis. By default an element can be
     * dragged on both axes.
     */
    axis?: "x" | "y"

    /**
     * The permitted draggable area. Either `top`/`left`/`right`/`bottom`
     * distances in pixels, relative to the element's origin, an element
     * the draggable element must stay within, or a function that returns
     * a `DragPointConstraint` to move the element itself.
     *
     * These are the element's constraints, shared with `pinch()`: without
     * its own, drag uses those set on pinch, and pinch uses these.
     * Whichever is set last applies to both. A `DragPointConstraint` only
     * applies to drag.
     *
     * An element is measured without its transform. For limits that
     * follow the element's scale and rotation, for instance while it's
     * pinched, pass `constrain(frame)`.
     */
    constraints?:
        | Partial<BoundingBox>
        | Element
        | DragConstraintsFunction
        | Constraints

    /**
     * How far, from `0` to `1`, the element can move outside its
     * constraints. Can be set per edge. Defaults to `0.35`.
     */
    elastic?: DragElastic

    /**
     * Whether to carry the gesture's velocity into an inertia animation
     * on release. Defaults to `true`.
     */
    momentum?: boolean

    /**
     * Options for the inertia animation that runs on release.
     */
    transition?: InertiaOptions

    /**
     * Animate back to the origin on release.
     */
    snapToOrigin?: boolean | "x" | "y"

    /**
     * Lock dragging to the first axis the pointer moves along.
     */
    directionLock?: boolean

    /**
     * Allow drag gestures to start on parent elements that are also
     * draggable. By default, only the innermost draggable element moves.
     */
    propagation?: boolean

    /**
     * Motion values to write the drag to, instead of the element's
     * `x` and `y`. When either is set, the element itself doesn't move,
     * so drag can drive other values, like a dial's rotation.
     *
     * ```javascript
     * const x = motionValue(0)
     * x.on("change", (v) => (dial.style.rotate = v + "deg"))
     * drag(dial, { axis: "x", x })
     * ```
     */
    x?: MotionValue<number>
    y?: MotionValue<number>

    /**
     * The element that starts the drag when pressed, instead of the
     * dragged element. For example, a photo viewer can drag a zoomed
     * photo from anywhere inside it.
     *
     * ```javascript
     * drag(photo, { surface: viewer })
     * ```
     */
    surface?: ElementOrSelector

    /**
     * The element that listens for the press, instead of the dragged
     * element. The same as `surface`, under a name that leaves
     * `surface` for the geometry a gesture moves through.
     *
     * ```javascript
     * drag(photo, { listenOn: viewer })
     * ```
     */
    listenOn?: ElementOrSelector

    /**
     * How far, in pixels, the pointer moves to change `x` or `y` by `1`,
     * for values in units other than pixels, like `paginate()`'s pages.
     * Negative moves the value against the pointer, as content that
     * follows the pointer does. A function measures it as each drag
     * starts.
     *
     * ```javascript
     * const pages = paginate(0, { count: 11 })
     * drag(viewport, { axis: "x", x: pages, distance: () => -viewport.offsetWidth })
     * ```
     *
     * Drag's thresholds, elastic and throw stay in pixels.
     */
    distance?: GestureDistance

    onStart?: DragHandler
    onMove?: DragHandler
    onEnd?: DragHandler
    onDirectionLock?: (axis: "x" | "y") => void
    onTransitionEnd?: () => void

    /**
     * Called when element constraints are measured. Return a new
     * `BoundingBox` to override them.
     */
    onMeasureConstraints?: (constraints: BoundingBox) => BoundingBox | void
}

/**
 * The limits of `x`/`y` values from `constrain(value)`, as drag
 * constraints and elastic, for drags not given their own.
 */
const valueConstraints = (
    x?: MotionValue<number>,
    y?: MotionValue<number>
): Pick<DragOptions, "constraints" | "elastic"> | undefined => {
    const lx = x?.limits
    const ly = y?.limits
    if (!lx && !ly) return

    /**
     * Read as each drag starts, as limits in pixels can change with the
     * distance a value's units are measured in.
     */
    return {
        constraints: {
            get left() {
                return lx?.min
            },
            get right() {
                return lx?.max
            },
            get top() {
                return ly?.min
            },
            get bottom() {
                return ly?.max
            },
        },
        elastic: {
            left: lx?.elastic,
            right: lx?.elastic,
            top: ly?.elastic,
            bottom: ly?.elastic,
        },
    }
}

const toProps = (options: DragOptions): MotionNodeOptions => {
    const { distance, x, y } = options
    if (distance !== undefined) {
        options = {
            ...options,
            x: x && scaleValue(x, distance),
            y: y && scaleValue(y, distance),
        }
    }

    const fromValues =
        !options.constraints && valueConstraints(options.x, options.y)

    return toNodeProps(
        fromValues
            ? { ...fromValues, ...options, constraints: fromValues.constraints }
            : options
    )
}

const toNodeProps = ({
    axis,
    constraints,
    elastic,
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
    x,
    y,
}: DragOptions): MotionNodeOptions => ({
    drag: axis || true,
    _dragX: x || (y && motionValue(0)),
    _dragY: y || (x && motionValue(0)),
    dragConstraints: constraints,
    dragElastic: elastic,
    dragMomentum: momentum,
    dragTransition: transition,
    dragSnapToOrigin: snapToOrigin,
    dragDirectionLock: directionLock,
    dragPropagation: propagation,
    onDragStart: onStart,
    onDrag: onMove,
    onDragEnd: onEnd,
    onDirectionLock,
    onDragTransitionEnd: onTransitionEnd,
    onMeasureDragConstraints: onMeasureConstraints,
})

const dragStyles = [
    "user-select",
    "-webkit-user-select",
    "-webkit-touch-callout",
    "touch-action",
]

/**
 * Apply the styles React's drag prop applies, so touch input drags
 * instead of panning the page, and text selection and native drag (ghost
 * image) don't interrupt the gesture. Returns a function that restores
 * the element's previous values.
 */
function applyDragStyles(element: HTMLElement, axis?: "x" | "y") {
    const { style } = element
    const draggable = element.getAttribute("draggable")
    const prev = dragStyles.map((key) => style.getPropertyValue(key))
    const touchAction = axis ? "pan-" + (axis === "x" ? "y" : "x") : "none"

    dragStyles.forEach((key, i) =>
        style.setProperty(key, i < 3 ? "none" : touchAction)
    )
    element.setAttribute("draggable", "false")

    return () => {
        dragStyles.forEach((key, i) => style.setProperty(key, prev[i]))
        draggable === null
            ? element.removeAttribute("draggable")
            : element.setAttribute("draggable", draggable)
    }
}

/**
 * Map page points into an element's parent's own pixels while a press
 * lasts, when an ancestor is transformed. Untransformed, points pass
 * through unchanged.
 */
function parentPoint(element: HTMLElement) {
    let local: ReturnType<typeof localPoint> | false | undefined
    const end = () => {
        local && local.stop()
        local = undefined
        window.removeEventListener("pointerup", end, true)
        window.removeEventListener("pointercancel", end, true)
    }
    return (point: Point): Point => {
        if (local === undefined) {
            local = false
            for (let a = element.parentElement; a; a = a.parentElement) {
                const { transform, perspective } = getComputedStyle(a)
                if (
                    (transform && transform !== "none") ||
                    (perspective && perspective !== "none")
                ) {
                    local = localPoint(element.parentElement!)
                    window.addEventListener("pointerup", end, true)
                    window.addEventListener("pointercancel", end, true)
                    break
                }
            }
        }
        if (!local) return point
        return local({ x: point.x - scrollX, y: point.y - scrollY })
    }
}

/**
 * Make elements draggable. Returns a function that removes the gesture.
 *
 * ```javascript
 * const stop = drag("#box", { axis: "x", constraints: { left: 0, right: 300 } })
 * ```
 *
 * The element's `x` and `y` are motion values shared with `animate()`
 * and `animateLayout()`, so these can animate the element after a drag.
 *
 * @public
 */
export function drag(
    layout: PoseLayout,
    options?: DragPoseOptions
): VoidFunction
export function drag(
    elementOrSelector: ElementOrSelector,
    options?: DragOptions
): VoidFunction
export function drag(
    elementOrSelector: ElementOrSelector | PoseLayout,
    options: DragOptions = {}
): VoidFunction {
    /**
     * An arrangement from pose(): move its values with the pointer.
     */
    if (isPoseLayout(elementOrSelector)) {
        return dragPose(elementOrSelector, options as DragPoseOptions)
    }
    if (options.listenOn) options = { ...options, surface: options.listenOn }

    const props = toProps(options)
    const scope = activeScope.current
    const surface: Element | undefined = options.surface
        ? resolveElements(options.surface)[0]
        : undefined

    if (surface) props.dragListener = false

    /**
     * Run callbacks in the active scope, so work they start is collected.
     */
    if (scope) {
        for (const key in props) {
            const value = props[key as keyof MotionNodeOptions]
            if (typeof value === "function") {
                ;(props as any)[key] = scope.bind(value)
            }
        }
    }

    const cleanups = resolveElements(elementOrSelector).map((element) => {
        scope?.track(element)
        const [node, release] = acquireDragNode(element as HTMLElement)

        /**
         * Measure layout even when not animating it, as constraints and
         * layout-shift correction are computed from it.
         */
        node.setOptions({ alwaysMeasureLayout: true })

        const controls = new BaseDragControls(
            visualElementStore.get(element) as VisualElement<HTMLElement>,
            releaseAxis,
            () => props
        )
        const removeListeners = controls.addListeners()
        draggedElements.add(element)

        /**
         * Read the pointer in the parent's own plane, through any 2D or
         * 3D transforms and perspective of its ancestors, such as a
         * posed card it sits on.
         */
        const visualElement = visualElementStore.get(element) as any
        const own = visualElement.getTransformPagePoint.bind(visualElement)
        const inParent = parentPoint(element as HTMLElement)
        visualElement.getTransformPagePoint = () => {
            const transform = own()
            return (point: Point) =>
                inParent(transform ? transform(point) : point)
        }
        const removeStyles = applyDragStyles(
            element as HTMLElement,
            options.axis
        )

        /**
         * Start the drag from the surface. Each element dragged from it
         * moves together. Only a primary pointer starts it: a second
         * finger is a pinch, not another drag.
         */
        const stopSurface =
            surface &&
            addPointerEvent(surface, "pointerdown", (event) =>
                controls.start(event)
            )

        return () => {
            draggedElements.delete(element)
            delete visualElement.getTransformPagePoint
            stopSurface?.()
            removeStyles()
            removeListeners?.()
            controls.cancel()
            controls.stopAnimation()
            release()
        }
    })

    const removeSurfaceStyles =
        surface && applyDragStyles(surface as HTMLElement, options.axis)

    return addToScope(() => {
        cleanups.forEach((cleanup) => cleanup())
        removeSurfaceStyles?.()
    })
}
