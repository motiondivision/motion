import { holdValue } from "../../value/hold"
import { Axis, BoundingBox, invariant, noop, Point } from "motion-utils"
import type { ValueAnimationTransition } from "../../animation/types"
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
import { mixNumber } from "../../utils/mix/number"
import type { MotionValue } from "../../value"
import { percent, px } from "../../value/types/numbers/units"
import { addValueToWillChange } from "../../value/will-change/add-will-change"
import type { PanInfo } from "../pan/types"
import { PanSession } from "../pan/PanSession"
import { isElementTextInput } from "../press/utils/is-text-input"
import { constraintsHooks } from "../constrain/store"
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
    element: VisualElement<HTMLElement>,
    /**
     * Where the release rests if animations are skipped, and the target
     * that decides whether it runs at all. Inertia otherwise finds its
     * own.
     */
    target?: number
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
     * Maps pointer movement into the element's parent's own pixels, for
     * values. Callbacks still get page points.
     */
    local?: { map(info: PanInfo): PanInfo; end(): void }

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
     * The per-axis resolved elastic values.
     */
    elastic = createBox()

    /**
     * The latest pointer event. Used as fallback when the `cancel` and `stop` functions are called without arguments.
     */
    private latestPointerEvent?: PointerEvent | null

    /**
     * The latest pan info. Used as fallback when the `cancel` and `stop` functions are called without arguments.
     */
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
            /**
             * Hold first: stopping can write the value, which mustn't
             * start it settling.
             */
            this.hold(true)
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
             * A measure-only node (domDrag) isn't measured again when a
             * render moves the element, so measure it now. This also
             * measures ref constraints again, via its "measure" listener.
             */
            if (projection?.isMeasureOnly) {
                measureScroll(projection)
                projection.updateLayout()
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
                let current = this.getAxisMotionValue(axis).get() || 0

                /**
                 * If the MotionValue is a CSS variable, like "var(--y)",
                 * resolve it so it can be converted to px below.
                 */
                if (isCSSVariableToken(current)) {
                    current =
                        getVariableValue(
                            current,
                            this.visualElement.current!
                        ) || 0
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

                this.originPoint[axis] = current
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

            const { offset } = this.local ? this.local.map(info) : info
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

            /**
             * Pinch can change the scale mid-drag, so follow it.
             */
            // Update each point with the latest position
            if (!constraintsHooks.get?.(this)?.drag(this as any, offset)) {
                this.updateAxis("x", offset)
                this.updateAxis("y", offset)
            }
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
            this.hold(false)

            this.latestPointerEvent = this.latestPanInfo = null
        }

        const resumeAnimation = () => {
            const { dragSnapToOrigin: snap } = this.getProps()
            /**
             * A value with resting points, like paginate()'s pages,
             * pressed mid-animation, returns to one.
             */
            if (
                snap ||
                this.constraints ||
                this.point ||
                this.getAxisMotionValue("x").destination ||
                this.getAxisMotionValue("y").destination
            ) {
                this.startAnimation({ x: 0, y: 0 })
            }
            this.hold(false)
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
        const { velocity } =
            (isDragging && finalPanInfo && this.local?.map(finalPanInfo)) ||
            finalPanInfo ||
            {}
        this.cancel()
        if (!isDragging || !finalPanInfo || !finalEvent) return

        this.startAnimation(velocity!, dragAxes)

        const { onDragEnd } = this.getProps()
        if (onDragEnd) {
            frame.postRender(() => onDragEnd(finalEvent, finalPanInfo))
        }
    }

    /**
     * Hold the x/y values from pressing to letting go, so a value like
     * paginate()'s pages doesn't settle under the pointer, and other
     * gestures leave it alone.
     */
    private hold(held: boolean) {
        eachAxis((axis) => holdValue(this.getAxisMotionValue(axis), this, held))
    }

    cancel() {
        this.isDragging = false
        this.local?.end()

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
        this.panSession && this.hold(false)
        this.panSession?.end()
        this.panSession = undefined
    }

    private updateAxis(axis: DragDirection, offset?: Point) {
        /**
         * Read drag per axis: a callback fired while updating the x axis
         * can synchronously re-render with new props.
         */
        const { drag } = this.readProps()

        // If we're not dragging this axis, do an early return.
        if (!offset || !shouldDrag(axis, drag, this.currentDirection)) return

        const axisValue = this.getAxisMotionValue(axis)
        let next = this.originPoint[axis] + offset[axis]

        // Apply constraints
        const constraints = this.constraints && this.constraints[axis]
        if (constraints) {
            next = applyConstraints(next, constraints, this.elastic[axis])
        }

        /**
         * A value from constrain(value) applies its own elastic, which
         * drag has already applied, so write to it directly.
         */
        this.point
            ? (this.point[axis] = next)
            : axisValue.limits
            ? axisValue.updateAndNotify(next)
            : axisValue.set(next)
    }

    private resolveConstraints() {
        const { dragConstraints, dragElastic } = this.getProps()
        this.elastic = resolveDragElastic(dragElastic)

        if (constraintsHooks.get?.(this)?.limit(this as any, false, true))
            return

        if (isElementConstraints(dragConstraints)) {
            /**
             * Ref constraints are measured with the layout. Scrolling a
             * `layoutScroll` ancestor since can move the element relative
             * to them without a layout measurement, so measure them again
             * (#2024). Otherwise keep them: they and the layout can both
             * have moved on the page since, e.g. when content above grows.
             */
            if (
                !this.constraints ||
                this.scroll !== measureScroll(this.visualElement.projection!)
            ) {
                this.constraints = this.resolveRefConstraints()
            }
        } else if (dragConstraints && typeof dragConstraints === "object") {
            /**
             * Relative constraints are already in the space of the x/y
             * motion values.
             */
            const { top, left, bottom, right } =
                dragConstraints as Partial<BoundingBox>
            this.constraints = {
                x: calcRelativeAxisConstraints(left, right),
                y: calcRelativeAxisConstraints(top, bottom),
            }
        } else {
            this.constraints = false
        }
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

        // TODO
        if (!projection || !projection.layout) return false

        /**
         * Refresh the scroll offsets of the root and `layoutScroll`
         * ancestors so the constraint's viewport box translates to the
         * layout's coordinates. The scroll captured when the layout was
         * measured can be stale if they've scrolled since — e.g. via the
         * browser restoring scroll on refresh, or an ancestor layout effect
         * running after this element's mount (#2829).
         */
        this.scroll = measureScroll(projection)

        const constraintsBox = measurePageBox(
            constraintsElement as HTMLElement,
            projection.root!,
            this.visualElement.getTransformPagePoint()
        )

        /**
         * layoutBox removes the scroll of `layoutScroll` ancestors, so
         * remove it from the constraints box too.
         */
        let measuredConstraints = calcViewportConstraints(
            projection.layout.layoutBox,
            projection.removeElementScroll(constraintsBox)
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

        const axisVelocity = (axis: DragDirection) =>
            dragMomentum &&
            !(this.point && dragSnapToOrigin) &&
            shouldDrag(axis, dragAxes || drag, this.currentDirection)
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

        const released = constraintsHooks
            .get?.(this)
            ?.release(this as any, axisVelocity, dragSnapToOrigin)
        if (released) return released.then(onDragTransitionEnd)
        const constraints: Partial<ResolvedConstraints> = this.constraints || {}

        const momentumAnimations = eachAxis((axis) => {
            if (!shouldDrag(axis, dragAxes || drag, this.currentDirection)) {
                return
            }

            let transition = constraints[axis] || {}

            if (
                dragSnapToOrigin === true ||
                (dragSnapToOrigin as unknown) === axis
            )
                transition = { min: 0, max: 0 }

            const inertia: ValueAnimationTransition<number> = {
                type: "inertia",
                velocity: axisVelocity(axis),
                ...options,
                ...transition,
            }

            return this.startAxisValueAnimation(axis, inertia)
        })

        // Run all animations and then resolve the new drag constraints.
        return Promise.all(momentumAnimations).then(onDragTransitionEnd)
    }

    /**
     * Release one axis with a transition, for constraints that set their
     * own release (see constrain()).
     */
    startAxisValueAnimation(
        axis: DragDirection,
        transition: ValueAnimationTransition<number>,
        target?: number
    ) {
        const value = this.getAxisMotionValue(axis)
        addValueToWillChange(this.visualElement, axis)
        const released = this.releaseAxis(
            axis,
            value,
            transition,
            this.visualElement,
            target
        )

        /**
         * A value from constrain(value) is already stretched where drag
         * left it, and the release keeps within its limits by itself.
         */
        if (value.limits) value.limits.free = value.animation

        return released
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
        const dragKey =
            `_drag${axis.toUpperCase()}` as `_drag${Uppercase<DragDirection>}`
        const props = this.readProps()
        const externalMotionValue = props[dragKey]

        return externalMotionValue
            ? externalMotionValue
            : this.visualElement.getValue(
                  axis,
                  this.visualElement.latestValues[axis] ?? 0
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
            constraintsHooks.get?.(this) ||
            !isElementConstraints(dragConstraints) ||
            !projection ||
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
        const constraints = this.constraints as ResolvedConstraints
        const boxProgress = { x: 0, y: 0 }
        eachAxis((axis) => {
            const latest = this.getAxisMotionValue(axis).get()
            boxProgress[axis] = calcOrigin(
                { min: latest, max: latest },
                constraints[axis] as Axis
            )
        })

        /**
         * Update the layout of this element and resolve the latest drag constraints
         */
        const { transformTemplate } = this.visualElement.getProps()
        this.visualElement.current.style.transform = transformTemplate
            ? transformTemplate({}, "")
            : "none"
        projection.root?.updateScroll()
        projection.updateLayout()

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

    addListeners() {
        if (!this.visualElement.current) return
        elementDragControls.set(this.visualElement, this)
        constraintsHooks.sync?.(this)
        const element = this.visualElement.current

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

        const measureDragConstraints = () => {
            const { dragConstraints } = this.getProps()
            const constraintsElement =
                isElementConstraints(dragConstraints) &&
                resolveConstraintsElement(dragConstraints)

            if (constraintsHooks.get?.(this)) return

            if (constraintsElement) {
                this.constraints = this.resolveRefConstraints()

                if (!stopResizeObservers) {
                    stopResizeObservers = startResizeObservers(
                        element,
                        constraintsElement as HTMLElement,
                        () => this.scalePositionWithinConstraints()
                    )
                }
            }
        }

        const { projection } = this.visualElement

        const stopMeasureLayoutListener = projection!.addEventListener(
            "measure",
            measureDragConstraints
        )

        if (!projection!.layout) {
            projection!.root?.updateScroll()
            projection!.updateLayout()
        }

        frame.read(measureDragConstraints)

        /**
         * Attach a window resize listener to scale the draggable target within its defined
         * constraints as the window resizes.
         */
        const stopResizeListener = addDomEvent(window, "resize", () =>
            this.scalePositionWithinConstraints()
        )

        /**
         * If the element's layout changes, calculate the delta and apply that to
         * the drag gesture's origin point.
         */
        const stopLayoutUpdateListener = projection!.addEventListener(
            "didUpdate",
            (({ delta, hasLayoutChanged }: LayoutUpdateData) => {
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
                        motionValue.set(
                            motionValue.get() + delta[axis].translate
                        )
                    })

                    this.visualElement.render()
                }
            }) as any
        )

        return () => {
            stopResizeListener()
            stopPointerListener()
            stopMeasureLayoutListener()
            stopLayoutUpdateListener()
            stopResizeObservers?.()
            constraintsHooks.remove?.(this)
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
