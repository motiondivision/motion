import { Axis, invariant, noop, Point } from "motion-utils"
import { animateMotionValue } from "../../animation/interfaces/motion-value"
import { getVariableValue } from "../../animation/utils/css-variables-conversion"
import { isCSSVariableToken } from "../../animation/utils/is-css-variable"
import { addDomEvent } from "../../events/add-dom-event"
import { addPointerEvent } from "../../events/add-pointer-event"
import { frame } from "../../frameloop/frame"
import type { MotionNodeOptions } from "../../node/types"
import {
    convertBoundingBoxToBox,
    convertBoxToBoundingBox,
} from "../../projection/geometry/conversion"
import { calcLength } from "../../projection/geometry/delta-calc"
import { createBox } from "../../projection/geometry/models"
import type {
    IProjectionNode,
    LayoutUpdateData,
} from "../../projection/node/types"
import { eachAxis } from "../../projection/utils/each-axis"
import { measurePageBox } from "../../projection/utils/measure"
import type { VisualElement } from "../../render/VisualElement"
import { addToScope } from "../../scope/active"
import type { MotionValue } from "../../value"
import { mixNumber } from "../../utils/mix/number"
import { percent, px } from "../../value/types/numbers/units"
import { addValueToWillChange } from "../../value/will-change/add-will-change"
import type { PanInfo } from "../pan/types"
import { createPanSession, type PanSession } from "../pan/session"
import { isElementTextInput } from "../press/utils/is-text-input"
import { elementDragControls } from "./state/controls"
import { setDragLock } from "./state/set-active"
import type { DragPointConstraint, ResolvedConstraints } from "./types"
import {
    applyConstraints,
    calcOrigin,
    calcRelativeAxisConstraints,
    calcViewportConstraints,
    defaultElastic,
    resolveDragElastic,
} from "./utils/constraints"

export interface DragControlOptions {
    /**
     * This distance after which dragging starts and a direction is locked in.
     *
     * @public
     */
    distanceThreshold?: number

    /**
     * Whether to immediately snap to the cursor when dragging starts.
     *
     * @public
     */
    snapToCursor?: boolean

    /**
     * Start dragging straight away, rather than once the pointer has moved
     * past `distanceThreshold`. For instance, to carry on a drag from
     * another element.
     *
     * @public
     */
    immediate?: boolean
}

type DragDirection = "x" | "y"

/**
 * The drag gesture of a visual element, shared by `drag()` and the `drag`
 * prop.
 */
export interface VisualElementDragControls {
    visualElement: VisualElement<HTMLElement>

    panSession?: PanSession

    /**
     * From the drag start (past the threshold) until release.
     */
    isDragging: boolean

    /**
     * Where the drag started, which pointer offsets are added to. Public
     * so pinch() can restart a drag from where it leaves the element.
     */
    readonly originPoint: Point

    /**
     * Re-measures ref constraints and keeps the element at the same
     * relative position within them.
     */
    scalePositionWithinConstraints(): void

    /**
     * The per-axis resolved elastic values.
     */
    elastic: ReturnType<typeof createBox>

    /**
     * Start a drag session from a press.
     */
    start(originEvent: PointerEvent, options?: DragControlOptions): void

    /**
     * End the drag as if released: the release animation, then
     * `onDragEnd`. `dragAxes` are the axes to animate on release, if not
     * the `drag` prop's, e.g. when drag was disabled mid-gesture.
     */
    stop(
        event?: PointerEvent,
        panInfo?: PanInfo,
        dragAxes?: MotionNodeOptions["drag"]
    ): void

    /**
     * End the drag without a release animation or `onDragEnd`.
     */
    cancel(): void

    /**
     * Clean up the pan session without modifying other drag state.
     * This is used during unmount to ensure event listeners are removed
     * without affecting projection animations or drag locks.
     */
    endPanSession(): void

    stopAnimation(): void

    /**
     * Drag works differently depending on which props are provided.
     *
     * - If _dragX and _dragY are provided, we output the gesture delta directly to those motion values.
     * - Otherwise, we apply the delta to the x/y motion values.
     */
    getAxisMotionValue(axis: DragDirection): MotionValue<any>

    getProps(): MotionNodeOptions

    /**
     * Start dragging from a press on the element, unless its props say
     * not to.
     */
    press(event: PointerEvent): void

    /**
     * Listens for presses on the element, layout changes and resizes.
     * Returns a function that removes the listeners.
     */
    addListeners(): VoidFunction | undefined
}

/**
 * Re-read the scroll of the projection's ancestors, and return that of the
 * `layoutScroll` ones as a key that changes when any of them scroll.
 *
 * Clear the cached scroll first so `updateScroll` bypasses its
 * per-animationId cache and re-reads the live value.
 */
function measureScroll(projection: IProjectionNode) {
    let key = ""

    for (const node of projection.path) {
        node.scroll = undefined
        node.updateScroll()

        const { scroll } = node as IProjectionNode
        if (node !== projection.root && scroll) {
            key += scroll.offset.x + "," + scroll.offset.y + ","
        }
    }

    return key
}

type ConstraintsElement = Element | { current: Element | null }

/**
 * `dragConstraints` can be an element, or a ref (`{ current }`) to one.
 */
const isElementConstraints = (
    constraints: MotionNodeOptions["dragConstraints"]
): constraints is ConstraintsElement =>
    !!constraints &&
    typeof constraints === "object" &&
    ("current" in constraints || "nodeType" in constraints)

const resolveConstraintsElement = (constraints: ConstraintsElement) =>
    "current" in constraints ? constraints.current : constraints

function startResizeObservers(
    element: HTMLElement,
    constraintsElement: HTMLElement,
    onResize: VoidFunction
): VoidFunction {
    if (typeof ResizeObserver === "undefined") return noop as VoidFunction

    /**
     * An observer reports each element once when it starts to observe it.
     * Those reports aren't resizes.
     */
    const initial = new Set<Element>([element, constraintsElement])
    const observer = new ResizeObserver((entries) =>
        entries.forEach(({ target }) => initial.delete(target) || onResize())
    )
    initial.forEach((target) => observer.observe(target))

    return addToScope(() => observer.disconnect())
}

const shouldDrag = (
    direction: DragDirection,
    drag: boolean | DragDirection | undefined,
    currentDirection: null | DragDirection
) =>
    (drag === true || drag === direction) &&
    (currentDirection === null || currentDirection === direction)

/**
 * The axis the pointer has moved more than 10px along, from the press,
 * `y` first. `null` until it has.
 */
const getCurrentDirection = ({ x, y }: Point): DragDirection | null =>
    Math.abs(y) > 10 ? "y" : Math.abs(x) > 10 ? "x" : null

export function expectsResolvedDragConstraints({
    dragConstraints,
    onMeasureDragConstraints,
}: MotionNodeOptions) {
    return isElementConstraints(dragConstraints) && !!onMeasureDragConstraints
}

/**
 * Makes the drag gesture of a visual element. Options are read from
 * `readProps()` (by default the visual element's props, as with a React
 * `motion` component, while `drag()` provides its own) whenever they're
 * needed, so they can change mid-gesture.
 */
export function createDragControls(
    visualElement: VisualElement<HTMLElement>,
    readProps: () => MotionNodeOptions = () => visualElement.getProps()
): VisualElementDragControls {
    let openDragLock: VoidFunction | null | undefined
    let currentDirection: DragDirection | null = null

    /**
     * The permitted boundaries of travel, in pixels.
     */
    let constraints: ResolvedConstraints | false = false

    /**
     * A constraint, from a `dragConstraints` function, that moves the
     * element itself, from the drag's latest pointer position.
     */
    let point: DragPointConstraint | false | undefined

    /**
     * The `layoutScroll` ancestors' scroll (see measureScroll) when ref
     * constraints were last measured.
     */
    let scroll: string | undefined

    /**
     * The latest pointer event and pan info. Used as fallback when `stop`
     * is called without arguments.
     */
    let latestPointerEvent: PointerEvent | null | undefined
    let latestPanInfo: PanInfo | null | undefined

    const controls = {
        visualElement,
        isDragging: false,
        originPoint: { x: 0, y: 0 },
        elastic: createBox(),
        start,
        stop,
        cancel,
        endPanSession,
        stopAnimation,
        getAxisMotionValue,
        getProps,
        press,
        addListeners,
        scalePositionWithinConstraints,
    } as VisualElementDragControls
    const { originPoint } = controls

    function getProps(): MotionNodeOptions {
        const props = readProps()
        const { dragElastic = defaultElastic, dragMomentum = true } = props
        return { ...props, dragElastic, dragMomentum }
    }

    function getAxisMotionValue(axis: DragDirection) {
        return (
            (readProps() as any)["_drag" + axis.toUpperCase()] ||
            visualElement.getValue(
                axis,
                visualElement.latestValues[axis] ?? 0
            )
        )
    }

    const isDragAxis = (
        axis: DragDirection,
        drag = readProps().drag,
        direction = currentDirection
    ) => shouldDrag(axis, drag, direction)

    function stopAnimation() {
        eachAxis((axis) => getAxisMotionValue(axis).stop())
    }

    function endPanSession() {
        controls.panSession?.end()
        controls.panSession = undefined
    }

    function cancel() {
        controls.isDragging = false

        const { projection, animationState } = visualElement

        if (projection) projection.isAnimationBlocked = false

        endPanSession()

        if (!readProps().dragPropagation && openDragLock) {
            openDragLock()
            openDragLock = null
        }

        animationState?.setActive("whileDrag", false)
    }

    function stop(
        event?: PointerEvent,
        panInfo?: PanInfo,
        dragAxes?: MotionNodeOptions["drag"]
    ) {
        const finalEvent = event || latestPointerEvent
        const finalPanInfo = panInfo || latestPanInfo

        const { isDragging } = controls
        cancel()
        if (!isDragging || !finalPanInfo || !finalEvent) return

        startAnimation(finalPanInfo.velocity, dragAxes)

        const { onDragEnd } = readProps()
        onDragEnd &&
            frame.postRender(() => onDragEnd(finalEvent, finalPanInfo))
    }

    function resolveRefConstraints() {
        const { dragConstraints, onMeasureDragConstraints } = readProps()
        if (!isElementConstraints(dragConstraints)) return false

        const constraintsElement = resolveConstraintsElement(dragConstraints)

        process.env.NODE_ENV !== "production" &&
            invariant(
                !!constraintsElement,
                "If `dragConstraints` is set as a React ref, that ref must be passed to another component's `ref` prop.",
                "drag-constraints-ref"
            )

        const { projection } = visualElement

        if (!projection || !projection.layout) return false

        /**
         * Refresh the scroll offsets of the root and `layoutScroll`
         * ancestors so the constraint's viewport box translates to the
         * layout's coordinates. The scroll captured when the layout was
         * measured can be stale if they've scrolled since — e.g. via the
         * browser restoring scroll on refresh, or an ancestor layout effect
         * running after this element's mount (#2829).
         */
        scroll = measureScroll(projection)

        /**
         * layoutBox removes the scroll of `layoutScroll` ancestors, so
         * remove it from the constraints box too.
         */
        let measured = calcViewportConstraints(
            projection.layout.layoutBox,
            projection.removeElementScroll(
                measurePageBox(
                    constraintsElement as HTMLElement,
                    projection.root!,
                    visualElement.getTransformPagePoint()
                )
            )
        )

        /**
         * An onMeasureDragConstraints listener can return constraints to
         * use instead.
         */
        const userConstraints = onMeasureDragConstraints?.(
            convertBoxToBoundingBox(measured)
        )
        if (userConstraints) measured = convertBoundingBoxToBox(userConstraints)

        return measured
    }

    function resolveConstraints() {
        const { dragConstraints, dragElastic } = getProps()

        if (isElementConstraints(dragConstraints)) {
            /**
             * Ref constraints are measured with the layout. Scrolling a
             * `layoutScroll` ancestor since can move the element relative
             * to them without a layout measurement, so measure them again
             * (#2024). Otherwise keep them: they and the layout can both
             * have moved on the page since, e.g. when content above grows.
             */
            if (
                !constraints ||
                scroll !== measureScroll(visualElement.projection!)
            ) {
                constraints = resolveRefConstraints()
            }
        } else if (dragConstraints && typeof dragConstraints === "object") {
            /**
             * Relative constraints are already in the space of the x/y
             * motion values.
             */
            const { top, left, bottom, right } = dragConstraints
            constraints = {
                x: calcRelativeAxisConstraints(left, right),
                y: calcRelativeAxisConstraints(top, bottom),
            }
        } else {
            constraints = false
        }

        controls.elastic = resolveDragElastic(dragElastic)
    }

    function startAnimation(
        velocity: Point,
        dragAxes?: MotionNodeOptions["drag"]
    ) {
        const {
            drag,
            dragMomentum,
            dragElastic,
            dragTransition,
            dragSnapToOrigin,
            onDragTransitionEnd,
        } = getProps()

        /**
         * Overdamp the boundary spring if `dragElastic` is disabled. There's
         * still a frame of spring animations.
         */
        const options = {
            bounceStiffness: dragElastic ? 200 : 1000000,
            bounceDamping: dragElastic ? 40 : 10000000,
            timeConstant: 750,
            restDelta: 1,
            restSpeed: 10,
            ...dragTransition,
        }

        const axes = dragAxes || drag

        const axisVelocity = (axis: DragDirection) =>
            dragMomentum &&
            !(point && dragSnapToOrigin) &&
            isDragAxis(axis, axes)
                ? velocity[axis]
                : 0

        if (point && !dragSnapToOrigin) {
            return point
                .release(
                    { x: axisVelocity("x"), y: axisVelocity("y") },
                    options
                )
                .then(onDragTransitionEnd)
        }

        const resolved: Partial<ResolvedConstraints> = constraints || {}

        return Promise.all(
            eachAxis((axis) => {
                if (!isDragAxis(axis, axes)) return

                const axisValue = getAxisMotionValue(axis)

                addValueToWillChange(visualElement, axis)

                return axisValue.start(
                    animateMotionValue(
                        axis,
                        axisValue,
                        0,
                        {
                            type: "inertia",
                            velocity: axisVelocity(axis),
                            ...options,
                            ...(dragSnapToOrigin === true ||
                            (dragSnapToOrigin as unknown) === axis
                                ? { min: 0, max: 0 }
                                : resolved[axis]),
                        },
                        visualElement,
                        false
                    )
                )
            })
        ).then(onDragTransitionEnd)
    }

    /**
     * Measure the live box - projection.layout may or may not include the
     * drag transform, depending on when it was measured.
     */
    function snapToCursor({ clientX, clientY }: PointerEvent) {
        const cursorPoint = { x: clientX, y: clientY }
        const cursor =
            visualElement.getTransformPagePoint()?.(cursorPoint) || cursorPoint
        const box = visualElement.measureViewportBox()

        eachAxis((axis) => {
            if (!isDragAxis(axis)) return

            const axisValue = getAxisMotionValue(axis)
            const { min, max } = box[axis]

            axisValue.set(
                (axisValue.get() || 0) + cursor[axis] - mixNumber(min, max, 0.5)
            )
        })
    }

    /**
     * When the viewport resizes we want to check if the measured constraints
     * have changed and, if so, reposition the element within those new constraints
     * relative to where it was before the resize.
     */
    function scalePositionWithinConstraints() {
        const { current, projection } = visualElement
        if (
            !current ||
            !isElementConstraints(readProps().dragConstraints) ||
            !projection ||
            !constraints
        )
            return

        /**
         * Stop current animations as there can be visual glitching if we try to do
         * this mid-animation
         */
        stopAnimation()

        /**
         * Record the relative position of the dragged element relative to the
         * constraints box and save as a progress value.
         */
        const prev = constraints
        const boxProgress = { x: 0, y: 0 }
        eachAxis((axis) => {
            const latest = getAxisMotionValue(axis).get()
            boxProgress[axis] = calcOrigin(
                { min: latest, max: latest },
                prev[axis] as Axis
            )
        })

        /**
         * Update the layout of this element and resolve the latest drag constraints
         */
        const { transformTemplate } = visualElement.getProps()
        current.style.transform = transformTemplate
            ? transformTemplate({}, "")
            : "none"
        projection.root?.updateScroll()
        projection.updateLayout()

        /**
         * Reset constraints so resolveConstraints() will recalculate them
         * with the freshly measured layout rather than returning the cached value.
         */
        constraints = false
        resolveConstraints()

        /**
         * For each axis, calculate the current progress of the layout axis
         * within the new constraints.
         */
        eachAxis((axis) => {
            const axisValue = getAxisMotionValue(axis)

            /**
             * An element resting at its origin has no offset to preserve,
             * and re-projecting 0 into the new constraints would move it.
             */
            if (!isDragAxis(axis, undefined, null) || !axisValue.get()) return

            const { min, max } = (constraints as ResolvedConstraints)[
                axis
            ] as Axis
            axisValue.set(mixNumber(min, max, boxProgress[axis]))
        })

        /**
         * Flush the updated transform to the DOM synchronously to prevent
         * a visual flash at the element's CSS layout position (0,0) when
         * the transform was stripped for measurement.
         */
        visualElement.render()
    }

    function start(originEvent: PointerEvent, options: DragControlOptions = {}) {
        /**
         * Don't start dragging if this component is exiting
         */
        if (visualElement.presenceContext?.isPresent === false) return

        const onStart = (event: PointerEvent, info: PanInfo) => {
            // Attempt to grab the global drag gesture lock
            const { drag, dragConstraints, dragPropagation, onDragStart } =
                readProps()

            if (drag && !dragPropagation) {
                openDragLock?.()
                openDragLock = setDragLock(drag)

                // If we don't have the lock, don't start dragging
                if (!openDragLock) return
            }

            latestPointerEvent = event
            latestPanInfo = info
            controls.isDragging = true
            currentDirection = null

            const { projection } = visualElement

            /**
             * A measure-only node (domDrag) isn't measured again when a
             * render moves the element, so measure it now. This also
             * measures ref constraints again, via its "measure" listener.
             */
            if (projection?.isMeasureOnly) {
                measureScroll(projection)
                projection.updateLayout()
            }

            resolveConstraints()

            if (projection) {
                projection.isAnimationBlocked = true
                projection.target = undefined
            }

            /**
             * Record gesture origin
             */
            eachAxis((axis) => {
                let current = getAxisMotionValue(axis).get() || 0

                /**
                 * If the MotionValue is a CSS variable, like "var(--y)",
                 * resolve it so it can be converted to px below.
                 */
                if (isCSSVariableToken(current)) {
                    current =
                        getVariableValue(current, visualElement.current!) || 0
                }

                /**
                 * If the MotionValue is a px or percentage value convert to px
                 */
                if (px.test(current)) {
                    current = parseFloat(current)
                } else if (percent.test(current)) {
                    const measuredAxis = projection?.layout?.layoutBox[axis]

                    if (measuredAxis) {
                        current =
                            calcLength(measuredAxis) *
                            (parseFloat(current) / 100)
                    }
                }

                originPoint[axis] = current
            })

            point =
                typeof dragConstraints === "function" &&
                dragConstraints(controls)

            onDragStart &&
                frame.update(() => onDragStart(event, info), false, true)

            addValueToWillChange(visualElement, "transform")

            visualElement.animationState?.setActive("whileDrag", true)
        }

        const onMove = (event: PointerEvent, info: PanInfo) => {
            latestPointerEvent = event
            latestPanInfo = info

            const {
                dragPropagation,
                dragDirectionLock,
                onDirectionLock,
                onDrag,
            } = readProps()

            // If we didn't successfully receive the gesture lock, early return.
            if (!dragPropagation && !openDragLock) return

            const { offset } = info

            if (dragDirectionLock && currentDirection === null) {
                currentDirection = getCurrentDirection(offset)

                /**
                 * Wait for more movement until a direction is set. Once
                 * it is, apply this move too: it can be the last before
                 * release when the browser coalesces a fast gesture.
                 */
                if (currentDirection === null) return

                onDirectionLock?.(currentDirection)
            }

            eachAxis((axis) => {
                /**
                 * Read drag per axis: a callback fired while updating the
                 * x axis can synchronously re-render with new props.
                 */
                if (!isDragAxis(axis)) return

                const axisValue = getAxisMotionValue(axis)
                let next = originPoint[axis] + offset[axis]

                const axisConstraints = constraints && constraints[axis]
                if (axisConstraints) {
                    next = applyConstraints(
                        next,
                        axisConstraints,
                        controls.elastic[axis]
                    )
                }

                point ? (point[axis] = next) : axisValue.set(next)
            })
            point && point.move()

            /**
             * Render now, rather than at the end of this frame: if the
             * element is about to change layout from a re-render, the
             * browser must read the latest box so the pointer and element
             * don't fall out of sync.
             */
            visualElement.render()

            /**
             * After the render, as it might trigger a state change, which
             * might trigger a layout update.
             */
            onDrag && frame.update(() => onDrag(event, info), false, true)
        }

        /**
         * A press by another pointer ends the current drag, as its
         * session ignores this pointer's moves and release.
         */
        controls.panSession && stop()

        const { current } = visualElement
        const { dragSnapToOrigin } = readProps()

        controls.panSession = createPanSession(
            originEvent,
            {
                onSessionStart: (event: PointerEvent) => {
                    options.snapToCursor && snapToCursor(event)
                    stopAnimation()
                },
                onStart,
                onMove,
                onSessionEnd: (event: PointerEvent, info: PanInfo) => {
                    stop(event, info)
                    latestPointerEvent = latestPanInfo = null
                },
                resumeAnimation: () => {
                    if (readProps().dragSnapToOrigin || constraints || point) {
                        startAnimation({ x: 0, y: 0 })
                    }
                },
            },
            {
                ...options,
                transformPagePoint: visualElement.getTransformPagePoint(),
                dragSnapToOrigin,
                contextWindow: current?.ownerDocument.defaultView,
                element: current,
            }
        )
    }

    function press(event: PointerEvent) {
        const { drag, dragListener = true } = readProps()
        const target = event.target as Element

        /**
         * Only block drag if clicking on a text input child element
         * (input, textarea, select, contenteditable) where users might
         * want to select text or interact with the control.
         *
         * Buttons and links don't block drag since they don't have
         * click-and-move actions of their own.
         */
        drag &&
            dragListener &&
            !(target !== visualElement.current && isElementTextInput(target)) &&
            start(event)
    }

    function addListeners() {
        const element = visualElement.current
        if (!element) return
        elementDragControls.set(visualElement, controls)

        /**
         * If using ref-based constraints, observe both the draggable element
         * and the constraint container for size changes via ResizeObserver.
         * Setup is deferred because dragConstraints.current is null when
         * addListeners first runs (React hasn't committed the ref yet).
         */
        let stopResizeObservers: VoidFunction | undefined

        const measureDragConstraints = () => {
            const { dragConstraints } = readProps()
            const constraintsElement =
                isElementConstraints(dragConstraints) &&
                resolveConstraintsElement(dragConstraints)

            if (constraintsElement) {
                constraints = resolveRefConstraints()

                stopResizeObservers ||= startResizeObservers(
                    element,
                    constraintsElement as HTMLElement,
                    scalePositionWithinConstraints
                )
            }
        }

        const projection = visualElement.projection!

        const stopMeasureLayoutListener = projection.addEventListener(
            "measure",
            measureDragConstraints
        )

        if (!projection.layout) {
            projection.root?.updateScroll()
            projection.updateLayout()
        }

        frame.read(measureDragConstraints)

        const stopListeners = [
            stopMeasureLayoutListener,

            /**
             * Start a drag from a press on the element.
             */
            addPointerEvent(element, "pointerdown", press),

            /**
             * Scale the element within its constraints as the window
             * resizes.
             */
            addDomEvent(window, "resize", scalePositionWithinConstraints),

            /**
             * If the element's layout changes mid-drag, add the change to
             * the gesture's origin, so it stays under the pointer.
             */
            projection.addEventListener("didUpdate", (({
                delta,
                hasLayoutChanged,
            }: LayoutUpdateData) => {
                if (controls.isDragging && hasLayoutChanged) {
                    eachAxis((axis) => {
                        /**
                         * Only compensate axes this gesture drags. A
                         * non-drag axis follows its layout instead, as
                         * nothing would ever move it back (e.g. snapping
                         * to origin only animates drag axes).
                         */
                        if (!isDragAxis(axis)) return

                        const motionValue = getAxisMotionValue(axis)
                        originPoint[axis] += delta[axis].translate
                        motionValue.set(
                            motionValue.get() + delta[axis].translate
                        )
                    })

                    visualElement.render()
                }
            }) as any),
        ]

        return () => {
            stopListeners.forEach((stopListener) => stopListener())
            stopResizeObservers?.()
        }
    }

    return controls
}

/**
 * Makes drag controls with `new`, as the old class did. The result is a
 * plain object: it isn't `instanceof VisualElementDragControls`, can't be
 * subclassed, and the gesture calls its own functions, not the object's.
 */
export const VisualElementDragControls = createDragControls as unknown as new (
    ...args: Parameters<typeof createDragControls>
) => VisualElementDragControls
