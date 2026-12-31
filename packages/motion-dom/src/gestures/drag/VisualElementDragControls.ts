import { Axis, invariant, noop, Point } from "motion-utils"
import type { ValueAnimationTransition } from "../../animation/types"
import { getVariableValue } from "../../animation/utils/css-variables-conversion"
import { isCSSVariableToken } from "../../animation/utils/is-css-variable"
import { addDomEvent } from "../../events/add-dom-event"
import { addPointerEvent } from "../../events/add-pointer-event"
import { cancelFrame, frame } from "../../frameloop/frame"
import type { MotionNodeOptions } from "../../node/types"
import {
    convertBoundingBoxToBox,
    convertBoxToBoundingBox,
} from "../../projection/geometry/conversion"
import { createBox } from "../../projection/geometry/models"
import type {
    IProjectionNode,
    LayoutUpdateData,
} from "../../projection/node/types"
import { eachAxis } from "../../projection/utils/each-axis"
import { measurePageBox } from "../../projection/utils/measure"
import { readTransformValue } from "../../render/dom/parse-transform"
import type { VisualElement } from "../../render/VisualElement"
import { addToScope } from "../../scope/active"
import { mixNumber } from "../../utils/mix/number"
import type { MotionValue } from "../../value"
import { percent, px } from "../../value/types/numbers/units"
import { addValueToWillChange } from "../../value/will-change/add-will-change"
import type { PanInfo } from "../pan/types"
import { PanSession } from "../pan/PanSession"
import { isElementTextInput } from "../press/utils/is-text-input"
import { elementDragControls } from "./state/controls"
import { setDragLock } from "./state/set-active"
import type { DragPointConstraint, ResolvedConstraints } from "./types"
import {
    applyConstraints,
    calcDragProgress,
    calcRelativeAxisConstraints,
    calcViewportConstraints,
    defaultElastic,
    resolveDragElastic,
} from "./utils/constraints"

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

export type ReleaseAxis = (
    axis: DragDirection,
    value: MotionValue<number>,
    transition: ValueAnimationTransition<number>,
    element: VisualElement<HTMLElement>
) => Promise<void>

export class BaseDragControls {
    visualElement: VisualElement<HTMLElement>

    panSession?: PanSession

    private openDragLock?: VoidFunction | null

    isDragging = false
    private currentDirection: DragDirection | null = null

    /**
     * Where the drag started, which pointer offsets are added to. Public
     * so pinch() can restart a drag from where it leaves the element.
     */
    originPoint: Point = { x: 0, y: 0 }

    /**
     * The permitted boundaries of travel, in pixels.
     */
    private constraints: ResolvedConstraints | false = false

    /**
     * A constraint, from a `dragConstraints` function, that moves the
     * element itself, from the drag's latest pointer position.
     */
    private point?: DragPointConstraint | false

    /**
     * The `layoutScroll` ancestors' scroll (see measureScroll) when ref
     * constraints were last measured.
     */
    private scroll?: string

    /**
     * Measure ref constraints. Set while these controls are listening.
     */
    private measureConstraints?: VoidFunction

    /**
     * Stop listening to the element's projection node.
     */
    private stopProjection?: VoidFunction

    /**
     * The per-axis resolved elastic values.
     */
    elastic = createBox()

    /**
     * Fallbacks for a programmatic stop() without a pointer event.
     */
    private latestPointerEvent?: PointerEvent | null
    private latestPanInfo?: PanInfo | null

    /**
     * Where drag options are read from. By default these are the
     * VisualElement's props (as with a React `motion` component), but the
     * vanilla `drag()` API provides its own.
     */
    private readProps: () => MotionNodeOptions

    constructor(
        visualElement: VisualElement<HTMLElement>,
        private releaseAxis: ReleaseAxis,
        readProps: () => MotionNodeOptions = () => visualElement.getProps()
    ) {
        this.visualElement = visualElement
        this.readProps = readProps
    }

    start(originEvent: PointerEvent, options: DragControlOptions = {}) {
        /**
         * Don't start dragging if this component is exiting
         */
        if (this.visualElement.presenceContext?.isPresent === false) return

        const onSessionStart = (event: PointerEvent) => {
            if (options.snapToCursor) this.snapToCursor(event)
            this.stopAnimation()
        }

        const onStart = (event: PointerEvent, info: PanInfo) => {
            // Attempt to grab the global drag gesture lock - maybe make this part of PanSession
            const { drag, dragConstraints, dragPropagation, onDragStart } =
                this.getProps()

            if (drag && !dragPropagation) {
                this.openDragLock?.()

                this.openDragLock = setDragLock(drag)

                // If we don 't have the lock, don't start dragging
                if (!this.openDragLock) return
            }

            this.latestPointerEvent = event
            this.latestPanInfo = info
            this.isDragging = true

            this.currentDirection = null

            const { projection } = this.visualElement

            /**
             * Without a projection node, nothing measures ref constraints
             * again when a render moves the element, so measure them now.
             * Their element might not have existed when drag started.
             */
            if (!projection?.layout) {
                this.constraints = false
                this.measureConstraints?.()
            }

            this.resolveConstraints()

            if (projection) {
                projection.isAnimationBlocked = true
                projection.target = undefined
            }

            /**
             * Record gesture origin and pointer offset
             */
            eachAxis((axis) => {
                this.originPoint[axis] = this.readPosition(axis)
            })

            this.point =
                typeof dragConstraints === "function" && dragConstraints(this)

            // Fire onDragStart event
            if (onDragStart) {
                frame.update(() => onDragStart(event, info), false, true)
            }

            addValueToWillChange(this.visualElement, "transform")

            this.visualElement.animationState?.setActive("whileDrag", true)
        }

        const onMove = (event: PointerEvent, info: PanInfo) => {
            this.latestPointerEvent = event
            this.latestPanInfo = info

            const {
                dragPropagation,
                dragDirectionLock,
                onDirectionLock,
                onDrag,
            } = this.getProps()

            // If we didn't successfully receive the gesture lock, early return.
            if (!dragPropagation && !this.openDragLock) return

            const { offset } = info
            // Attempt to detect drag direction if directionLock is true
            if (dragDirectionLock && this.currentDirection === null) {
                this.currentDirection = getCurrentDirection(offset)

                /**
                 * Wait for more movement until a direction is set. Once
                 * it is, apply this move too: it can be the last before
                 * release when the browser coalesces a fast gesture.
                 */
                if (this.currentDirection === null) return

                onDirectionLock && onDirectionLock(this.currentDirection)
            }

            // Update each point with the latest position
            this.updateAxis("x", offset)
            this.updateAxis("y", offset)
            this.point && this.point.move()

            /**
             * Ideally we would leave the renderer to fire naturally at the end of
             * this frame but if the element is about to change layout as the result
             * of a re-render we want to ensure the browser can read the latest
             * bounding box to ensure the pointer and element don't fall out of sync.
             */
            this.visualElement.render()

            /**
             * This must fire after the render call as it might trigger a state
             * change which itself might trigger a layout update.
             */
            if (onDrag) {
                frame.update(() => onDrag(event, info), false, true)
            }
        }

        const onSessionEnd = (event: PointerEvent, info: PanInfo) => {
            this.stop(event, info)

            this.latestPointerEvent = this.latestPanInfo = null
        }

        const resumeAnimation = () => {
            const { dragSnapToOrigin: snap } = this.getProps()
            if (snap || this.constraints || this.point) {
                this.startAnimation({ x: 0, y: 0 })
            }
        }

        const { dragSnapToOrigin } = this.getProps()

        /**
         * A press by another pointer ends the current drag, as its
         * session ignores this pointer's moves and release.
         */
        this.panSession && this.stop()
        this.panSession = new PanSession(
            originEvent,
            {
                onSessionStart,
                onStart,
                onMove,
                onSessionEnd,
                resumeAnimation,
            },
            {
                ...options,
                transformPagePoint: this.visualElement.getTransformPagePoint(),
                dragSnapToOrigin,
                contextWindow:
                    this.visualElement.current?.ownerDocument.defaultView,
                element: this.visualElement.current,
            }
        )
    }

    /**
     * @param dragAxes - The axes to animate on release, if not the `drag`
     * prop's, e.g. when drag was disabled mid-gesture.
     */
    stop(
        event?: PointerEvent,
        panInfo?: PanInfo,
        dragAxes?: MotionNodeOptions["drag"]
    ) {
        const finalEvent = event || this.latestPointerEvent
        const finalPanInfo = panInfo || this.latestPanInfo

        const isDragging = this.isDragging
        this.cancel()
        if (!isDragging || !finalPanInfo || !finalEvent) return

        const { velocity } = finalPanInfo
        this.startAnimation(velocity, dragAxes)

        const { onDragEnd } = this.getProps()
        if (onDragEnd) {
            frame.postRender(() => onDragEnd(finalEvent, finalPanInfo))
        }
    }

    cancel() {
        this.isDragging = false

        const { projection, animationState } = this.visualElement

        if (projection) {
            projection.isAnimationBlocked = false
        }

        this.endPanSession()

        if (!this.getProps().dragPropagation && this.openDragLock) {
            this.openDragLock()
            this.openDragLock = null
        }

        animationState?.setActive("whileDrag", false)
    }

    /**
     * Clean up the pan session without modifying other drag state.
     * This is used during unmount to ensure event listeners are removed
     * without affecting projection animations or drag locks.
     */
    endPanSession() {
        this.panSession?.end()
        this.panSession = undefined
    }

    private updateAxis(axis: DragDirection, offset: Point) {
        /**
         * Read drag per axis: a callback fired while updating the x axis
         * can synchronously re-render with new props.
         */
        const { drag } = this.readProps()

        // If we're not dragging this axis, do an early return.
        if (!shouldDrag(axis, drag, this.currentDirection)) return

        const axisValue = this.getAxisMotionValue(axis)
        let next = this.originPoint[axis] + offset[axis]

        // Apply constraints
        const constraints = this.constraints && this.constraints[axis]
        if (constraints) {
            next = applyConstraints(next, constraints, this.elastic[axis])
        }

        this.point ? (this.point[axis] = next) : axisValue.set(next)
    }

    private resolveConstraints() {
        const { dragConstraints, dragElastic } = this.getProps()

        if (isElementConstraints(dragConstraints)) {
            const { projection } = this.visualElement

            /**
             * Ref constraints are measured with the layout. Scrolling a
             * `layoutScroll` ancestor since can move the element relative
             * to them without a layout measurement, so measure them again
             * (#2024). Otherwise keep them: they and the layout can both
             * have moved on the page since, e.g. when content above grows.
             */
            if (
                !this.constraints ||
                (projection && this.scroll !== measureScroll(projection))
            ) {
                this.constraints = this.resolveRefConstraints()
            }
        } else if (dragConstraints && typeof dragConstraints === "object") {
            /**
             * Relative constraints are already in the space of the x/y
             * motion values.
             */
            const { top, left, bottom, right } = dragConstraints
            this.constraints = {
                x: calcRelativeAxisConstraints(left, right),
                y: calcRelativeAxisConstraints(top, bottom),
            }
        } else {
            this.constraints = false
        }

        this.elastic = resolveDragElastic(dragElastic)
    }

    private resolveRefConstraints() {
        const { dragConstraints: constraints, onMeasureDragConstraints } =
            this.getProps()
        if (!isElementConstraints(constraints)) return false

        const constraintsElement = resolveConstraintsElement(constraints)

        process.env.NODE_ENV !== "production" &&
            invariant(
                !!constraintsElement,
                "If `dragConstraints` is set as a React ref, that ref must be passed to another component's `ref` prop.",
                "drag-constraints-ref"
            )

        const { projection } = this.visualElement
        const layoutBox = projection?.layout?.layoutBox

        /**
         * Refresh the scroll offsets of the root and `layoutScroll`
         * ancestors so the constraint's viewport box translates to the
         * layout's coordinates. The scroll captured when the layout was
         * measured can be stale if they've scrolled since — e.g. via the
         * browser restoring scroll on refresh, or an ancestor layout effect
         * running after this element's mount (#2829).
         */
        if (projection) this.scroll = measureScroll(projection)

        /**
         * Without a layout to compare them with, the constraints and the
         * element are both measured in the viewport.
         */
        const measure = (element: HTMLElement) =>
            measurePageBox(
                element,
                layoutBox ? projection.root : {},
                this.visualElement.getTransformPagePoint()
            )
        const constraintsBox = measure(constraintsElement as HTMLElement)

        /**
         * layoutBox removes the scroll of `layoutScroll` ancestors, so
         * remove it from the constraints box too.
         */
        let measuredConstraints = layoutBox
            ? calcViewportConstraints(
                  layoutBox,
                  projection.removeElementScroll(constraintsBox)
              )
            : calcViewportConstraints(
                  this.withTransform(this.getBaseTransform(), measure),
                  constraintsBox
              )

        /**
         * If there's an onMeasureDragConstraints listener we call it and
         * if different constraints are returned, set constraints to that
         */
        if (onMeasureDragConstraints) {
            const userConstraints = onMeasureDragConstraints(
                convertBoxToBoundingBox(measuredConstraints)
            )

            if (userConstraints) {
                measuredConstraints = convertBoundingBoxToBox(userConstraints)
            }
        }

        return measuredConstraints
    }

    private startAnimation(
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
        } = this.getProps()

        /**
         * Overdamp the boundary spring if `dragElastic` is disabled. There's still a frame
         * of spring animations so we should look into adding a disable spring option to `inertia`.
         * We could do something here where we affect the `bounceStiffness` and `bounceDamping`
         * using the value of `dragElastic`.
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
            !(this.point && dragSnapToOrigin) &&
            shouldDrag(axis, axes, this.currentDirection)
                ? velocity[axis]
                : 0

        if (this.point && !dragSnapToOrigin) {
            return this.point
                .release(
                    { x: axisVelocity("x"), y: axisVelocity("y") },
                    options
                )
                .then(onDragTransitionEnd)
        }

        const constraints: Partial<ResolvedConstraints> = this.constraints || {}

        const momentumAnimations = eachAxis((axis) => {
            if (!shouldDrag(axis, axes, this.currentDirection)) return

            const snap = dragSnapToOrigin === true || dragSnapToOrigin === axis
            const inertia: ValueAnimationTransition<number> = {
                type: "inertia",
                velocity: axisVelocity(axis),
                ...options,
                ...(snap ? { min: 0, max: 0 } : constraints[axis]),
            }

            const value = this.getAxisMotionValue(axis)
            addValueToWillChange(this.visualElement, axis)
            return this.releaseAxis(axis, value, inertia, this.visualElement)
        })

        return Promise.all(momentumAnimations).then(onDragTransitionEnd)
    }

    stopAnimation() {
        eachAxis((axis) => this.getAxisMotionValue(axis).stop())
    }

    /**
     * Drag works differently depending on which props are provided.
     *
     * - If _dragX and _dragY are provided, we output the gesture delta directly to those motion values.
     * - Otherwise, we apply the delta to the x/y motion values.
     */
    getAxisMotionValue(axis: DragDirection) {
        const props = this.readProps()
        const external = axis === "x" ? props._dragX : props._dragY
        const { visualElement } = this
        return (
            external ||
            visualElement.getValue(axis, visualElement.latestValues[axis] ?? 0)
        )
    }

    /**
     * Measure the live box - projection.layout may or may not include the
     * drag transform, depending on when it was measured.
     */
    private snapToCursor({ clientX, clientY }: PointerEvent) {
        const { drag } = this.getProps()
        const point = { x: clientX, y: clientY }
        const cursor =
            this.visualElement.getTransformPagePoint()?.(point) || point
        const box = this.visualElement.measureViewportBox()

        eachAxis((axis) => {
            if (!shouldDrag(axis, drag, this.currentDirection)) return

            const axisValue = this.getAxisMotionValue(axis)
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
    scalePositionWithinConstraints() {
        if (!this.visualElement.current) return

        const { drag, dragConstraints } = this.getProps()
        const { projection } = this.visualElement
        if (
            !isElementConstraints(dragConstraints) ||
            !this.constraints
        )
            return

        /**
         * Stop current animations as there can be visual glitching if we try to do
         * this mid-animation
         */
        this.stopAnimation()

        /**
         * Record the relative position of the dragged element relative to the
         * constraints box and save as a progress value.
         */
        const constraints = this.constraints
        const boxProgress = { x: 0, y: 0 }
        eachAxis((axis) => {
            boxProgress[axis] = calcDragProgress(
                this.readPosition(axis),
                constraints[axis]
            )
        })

        /**
         * Update the layout of this element and resolve the latest drag constraints
         */
        if (projection) {
            this.visualElement.current.style.transform = this.getBaseTransform()
            projection.root?.updateScroll()
            projection.updateLayout()
        }

        /**
         * Reset constraints so resolveConstraints() will recalculate them
         * with the freshly measured layout rather than returning the cached value.
         */
        this.constraints = false
        this.resolveConstraints()

        /**
         * For each axis, calculate the current progress of the layout axis
         * within the new constraints.
         */
        eachAxis((axis) => {
            const axisValue = this.getAxisMotionValue(axis)

            /**
             * An element resting at its origin has no offset to preserve,
             * and re-projecting 0 into the new constraints would move it.
             */
            if (!shouldDrag(axis, drag, null) || !axisValue.get()) return

            /**
             * Calculate a new transform based on the previous box progress
             */
            const { min, max } = (this.constraints as ResolvedConstraints)[
                axis
            ] as Axis
            axisValue.set(mixNumber(min, max, boxProgress[axis]))
        })

        /**
         * Flush the updated transform to the DOM synchronously to prevent
         * a visual flash at the element's CSS layout position (0,0) when
         * the transform was stripped for measurement.
         */
        this.visualElement.render()
    }

    /**
     * An axis's value in px, the unit of pointer offsets and constraints.
     * A CSS variable is resolved first. px and % values are converted
     * directly. Any other unit, or calc(), is resolved by the browser.
     */
    private readPosition(axis: DragDirection): number {
        const element = this.visualElement.current!
        let current = this.getAxisMotionValue(axis).get() || 0

        if (isCSSVariableToken(current)) {
            current = getVariableValue(current, element) || 0
        }

        if (typeof current !== "string") return current
        if (px.test(current)) return parseFloat(current)

        /**
         * A translate percentage is of the element's own size, which its
         * transform doesn't change. An SVG element has no offset size, so
         * the browser resolves it below.
         */
        if (percent.test(current) && "offsetWidth" in element) {
            return (
                (element[axis === "x" ? "offsetWidth" : "offsetHeight"] *
                    parseFloat(current)) /
                100
            )
        }

        return this.withTransform(
            `translate${axis.toUpperCase()}(${current})`,
            (el) => readTransformValue(el, axis)
        )
    }

    /**
     * The transform the element has at its origin.
     */
    private getBaseTransform(): string {
        const { transformTemplate } = this.visualElement.getProps()
        return transformTemplate ? transformTemplate({}, "") : "none"
    }

    /**
     * Read the element with another transform. Restoring its own in the
     * same task doesn't paint.
     */
    private withTransform<T>(
        transform: string,
        read: (element: HTMLElement) => T
    ): T {
        const element = this.visualElement.current!
        const { style } = element
        const prev = style.transform
        style.transform = transform
        const result = read(element)
        style.transform = prev
        return result
    }

    /**
     * Start dragging from a press on the element, unless its props say
     * not to.
     */
    press = (event: PointerEvent) => {
        const element = this.visualElement.current
        const { drag, dragListener = true } = this.getProps()
        const target = event.target as Element

        /**
         * Only block drag if clicking on a text input child element
         * (input, textarea, select, contenteditable) where users might
         * want to select text or interact with the control.
         *
         * Buttons and links don't block drag since they don't have
         * click-and-move actions of their own.
         */
        const isClickingTextInputChild =
            target !== element && isElementTextInput(target)

        if (drag && dragListener && !isClickingTextInputChild) {
            this.start(event)
        }
    }

    /**
     * Listen to the element's projection node. It might not have one, or be
     * given it once these controls are listening (see its `mount`).
     */
    followProjection() {
        const { measureConstraints } = this
        const { projection } = this.visualElement
        if (!measureConstraints || !projection) return

        this.stopProjection?.()
        if (this.isDragging) projection.isAnimationBlocked = true

        const stopMeasure = projection.addEventListener(
            "measure",
            measureConstraints
        )

        /**
         * If the element's layout changes, calculate the delta and apply that to
         * the drag gesture's origin point.
         */
        const stopUpdate = projection.addEventListener("didUpdate", (({
            delta,
            hasLayoutChanged,
        }: LayoutUpdateData) => {
            if (this.isDragging && hasLayoutChanged) {
                eachAxis((axis) => {
                    /**
                     * Only compensate axes this gesture drags. A
                     * non-drag axis follows its layout instead, as
                     * nothing would ever move it back (e.g. snapping
                     * to origin only animates drag axes).
                     */
                    if (
                        !shouldDrag(
                            axis,
                            this.getProps().drag,
                            this.currentDirection
                        )
                    )
                        return

                    const motionValue = this.getAxisMotionValue(axis)
                    this.originPoint[axis] += delta[axis].translate
                    motionValue.set(motionValue.get() + delta[axis].translate)
                })

                this.visualElement.render()
            }
        }) as any)

        this.stopProjection = () => {
            stopMeasure()
            stopUpdate()
        }
    }

    addListeners() {
        const element = this.visualElement.current
        if (!element) return
        elementDragControls.set(this.visualElement, this)

        /**
         * Attach a pointerdown event listener on this DOM element to initiate drag tracking.
         */
        const stopPointerListener = addPointerEvent(
            element,
            "pointerdown",
            this.press
        )

        /**
         * If using ref-based constraints, observe both the draggable element
         * and the constraint container for size changes via ResizeObserver.
         * Setup is deferred because dragConstraints.current is null when
         * addListeners first runs (React hasn't committed the ref yet).
         */
        let stopResizeObservers: VoidFunction | undefined

        const onResize = () => this.scalePositionWithinConstraints()
        const measureConstraints = () => {
            const { dragConstraints } = this.getProps()
            const constraintsElement =
                isElementConstraints(dragConstraints) &&
                resolveConstraintsElement(dragConstraints)

            if (constraintsElement && this.visualElement.current) {
                this.constraints = this.resolveRefConstraints()

                if (!stopResizeObservers) {
                    stopResizeObservers = startResizeObservers(
                        element,
                        constraintsElement as HTMLElement,
                        onResize
                    )
                }
            }
        }

        this.measureConstraints = measureConstraints
        this.followProjection()

        const { projection } = this.visualElement
        if (projection && !projection.layout) {
            projection.root?.updateScroll()
            projection.updateLayout()
        }

        frame.read(measureConstraints)

        /**
         * Attach a window resize listener to scale the draggable target within its defined
         * constraints as the window resizes.
         */
        const stopResizeListener = addDomEvent(window, "resize", onResize)

        return () => {
            stopResizeListener()
            stopPointerListener()
            cancelFrame(measureConstraints)
            this.stopProjection?.()
            this.measureConstraints = undefined
            stopResizeObservers?.()
        }
    }

    getProps(): MotionNodeOptions {
        const props = this.readProps()
        const { dragElastic = defaultElastic, dragMomentum = true } = props
        return { ...props, dragElastic, dragMomentum }
    }
}

type ConstraintsElement = Element | { current: Element | null }

/**
 * `dragConstraints` can be an element, or a ref (`{ current }`) to one.
 */
function isElementConstraints(
    constraints: MotionNodeOptions["dragConstraints"]
): constraints is ConstraintsElement {
    return (
        !!constraints &&
        typeof constraints === "object" &&
        ("current" in constraints || "nodeType" in constraints)
    )
}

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

function shouldDrag(
    direction: DragDirection,
    drag: boolean | DragDirection | undefined,
    currentDirection: null | DragDirection
) {
    return (
        (drag === true || drag === direction) &&
        (currentDirection === null || currentDirection === direction)
    )
}

/**
 * Based on an x/y offset determine the current drag direction. If both axis' offsets are lower
 * than the provided threshold, return `null`.
 *
 * @param offset - The x/y offset from origin.
 * @param lockThreshold - (Optional) - the minimum absolute offset before we can determine a drag direction.
 */
const getCurrentDirection = (
    offset: Point,
    lockThreshold = 10
): DragDirection | null =>
    Math.abs(offset.y) > lockThreshold
        ? "y"
        : Math.abs(offset.x) > lockThreshold
        ? "x"
        : null

export function expectsResolvedDragConstraints({
    dragConstraints,
    onMeasureDragConstraints,
}: MotionNodeOptions) {
    return isElementConstraints(dragConstraints) && !!onMeasureDragConstraints
}
