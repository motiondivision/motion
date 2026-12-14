import { animateMotionValue } from "../../animation/animate-motion-value"
import { cancelFrame, frame } from "../../frame/index"
import type { Box, VisualElement } from "../../render/VisualElement"
import { warnOnce } from "../../utils/errors"
import { mixNumber } from "../../utils/mix-number"
import { noop } from "../../utils/noop"
import { resize } from "../../viewport/resize"
import type { MotionValue } from "../../value/index"
import { createPanSession, PanInfo, PanSession, Point } from "../pan/session"
import { pinching, setDragLock } from "./lock"
import type { DragAxis, DragBox, DragPointConstraint, DragProps } from "./types"

export interface DragControlsState {
    /** From the drag start (past the threshold) until release. */
    isDragging: boolean
    /**
     * Starts a drag session from a press, `snapToCursor` centring the
     * element on it, after the pointer moves `threshold` px (default 3).
     */
    start_(
        event: PointerEvent,
        snapToCursor?: boolean,
        threshold?: number
    ): void
    /** Ends a drag as if its pointer lifted: `onDragEnd`, then the release animation. */
    end_(): void
    /** Ends any gesture, without callbacks, and stops the release animation. */
    stop_(): void
    /** Listens for presses on the element and for size changes. */
    addListeners_(): VoidFunction
    /** The motion value drag moves on `axis`. */
    getAxisMotionValue_(axis: DragAxis): MotionValue<any>
    /**
     * Measures the element's layout again during a drag and, unless
     * `keep`, moves it by how much its layout moved since the last
     * measure, so it stays under the pointer.
     */
    relayout_(keep?: boolean): void
}

/**
 * The drag state of every draggable visual element.
 */
export const elementDragControls = /* @__PURE__ */ new WeakMap<
    VisualElement,
    DragControlsState
>()

/**
 * Draggables whose constraints are measured in the next read step, all in
 * one batch: every transform reset, then every read, then every restore,
 * so the browser lays out once rather than once per element.
 */
const measureJobs = /* @__PURE__ */ new Map<any, VoidFunction>()
let batching: boolean | undefined
const measureAll = () => {
    const transforms: string[] = []
    measureJobs.forEach((_, element) => {
        transforms.push(element.style.transform)
        element.style.transform = "none"
    })
    batching = true
    measureJobs.forEach((job) => job())
    batching = false
    let i = 0
    measureJobs.forEach((_, element) => {
        element.style.transform = transforms[i++]
    })
    measureJobs.clear()
}

interface Range {
    min?: number
    max?: number
}

/**
 * The drags in progress, by visual element: a layout update measures them
 * again (React may move them without rendering them).
 */
export const activeDrags = /* @__PURE__ */ new Map<
    VisualElement,
    DragControlsState
>()

const axes: DragAxis[] = ["x", "y"]

const edges = {
    x: ["left", "right"],
    y: ["top", "bottom"],
} as const

const isTextInput = (target: any, element: any) =>
    target !== element &&
    (target.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/**
 * The drag gesture of a visual element, shared by `drag()` and the
 * `motion` component. Options are read from `getProps()` (component prop
 * names) whenever they're needed, so they can change mid-gesture.
 */
export const createDragControls = (
    visualElement: VisualElement,
    getProps: () => DragProps
): DragControlsState => {
    let session: PanSession | undefined
    let unlock: VoidFunction | null | undefined
    /** 0: pressed, 1: dragging, 2: blocked by another drag's lock */
    let state = 0
    let direction: DragAxis | null = null
    /** The `drag` prop when the drag started, for a release after it's turned off. */
    let dragging: DragProps["drag"]
    let constraints: Record<DragAxis, Range> | false = false
    let point: DragPointConstraint | undefined
    /** Whether the press stopped a release animation. */
    let interrupted: boolean
    let release: Promise<unknown> | undefined
    let pinches: number
    const origin = { x: 0, y: 0 }
    /** Offset to discount: pointer movement during a pinch. */
    const base = { x: 0, y: 0 }

    const getAxisMotionValue = (axis: DragAxis, create = true) =>
        (getProps() as any)["_drag" + axis.toUpperCase()] ||
        visualElement.getValue(
            axis,
            // Made from the latest value (`initial`, for example)
            create ? visualElement.latestValues[axis] ?? 0 : undefined
        )

    const shouldDrag = (axis: DragAxis) => {
        const drag = getProps().drag || dragging
        return (
            (drag === true || drag === axis) &&
            (!direction || direction === axis)
        )
    }

    /**
     * A value in px: percentages are of the element's size, CSS variables
     * are read from the element.
     */
    const toPixels = (value: any, axis: DragAxis): number => {
        if (typeof value !== "string") return value || 0
        if (value.endsWith("%")) {
            const { min, max } = visualElement.measureViewportBox()[axis]
            return (parseFloat(value) / 100) * (max - min)
        }
        if (value.startsWith("var(")) {
            value = getComputedStyle(
                visualElement.current as Element
            ).getPropertyValue(value.slice(4, -1).split(",")[0].trim())
        }
        return parseFloat(value) || 0
    }

    const elastic = (axis: DragAxis, edge: 0 | 1): number => {
        const { dragElastic: e } = getProps()
        return typeof e === "object"
            ? e[edges[axis][edge]] || 0
            : e === undefined || e === true
            ? 0.5
            : e || 0
    }

    /**
     * Resolves box or element constraints into a value range per axis.
     * Element constraints are measured: the element's box (without its
     * own translation) must stay inside the constraint element's box.
     */
    /**
     * The element's box without its transform (`none` also tells a
     * `measureViewportBox` override so).
     */
    const measureUntransformed = () => {
        const { style } = visualElement.current as HTMLElement
        const transform = style.transform
        batching || (style.transform = "none")
        const box = visualElement.measureViewportBox()
        batching || (style.transform = transform)
        return box
    }

    const getConstraintsElement = (): Element | undefined => {
        const { dragConstraints: c } = getProps() as any
        const target = c && "current" in c ? c.current : c
        return target?.getBoundingClientRect && target
    }

    const resolveConstraints = () => {
        const { dragConstraints: c, onMeasureDragConstraints } = getProps()
        const target: any = getConstraintsElement()
        let box: DragBox | void = (target || c) as DragBox
        if (!box || typeof box === "function" || "current" in box) {
            process.env.NODE_ENV !== "production" &&
                warnOnce(
                    !box || !("current" in box),
                    "If `dragConstraints` is set as a React ref, that ref must be passed to another component's `ref` prop.",
                    "drag-constraints-ref"
                )
            return (constraints = false)
        }
        if (target) {
            const outer = target.getBoundingClientRect()
            // The element's layout box
            const inner = measureUntransformed()
            const relative = {} as any
            axes.forEach((axis) => {
                const [start, end] = edges[axis]
                let min = outer[start] - inner[axis].min
                let max = outer[end] - inner[axis].max
                if (min > max) [min, max] = [max, min]
                relative[start] = min
                relative[end] = max
            })
            box = onMeasureDragConstraints?.(relative) || relative
        }
        constraints = {
            x: { min: box!.left, max: box!.right },
            y: { min: box!.top, max: box!.bottom },
        }
    }

    const applyConstraints = (value: number, axis: DragAxis) => {
        const range = constraints && constraints[axis]
        if (range) {
            const { min, max } = range
            if (min !== undefined && value < min) {
                return mixNumber(min, value, elastic(axis, 0))
            }
            if (max !== undefined && value > max) {
                return mixNumber(max, value, elastic(axis, 1))
            }
        }
        return value
    }

    const readOrigin = () =>
        axes.forEach((axis) => {
            if (shouldDrag(axis)) {
                origin[axis] = toPixels(getAxisMotionValue(axis).get(), axis)
            }
        })

    const lockDirection = ({ x, y }: Point) => {
        if (Math.abs(x) > 10 || Math.abs(y) > 10) {
            direction = Math.abs(x) > Math.abs(y) ? "x" : "y"
            getProps().onDirectionLock?.(direction)
        }
    }

    /**
     * Animates the element to rest from a release at `velocity`: within
     * its constraints (or to its origin), with inertia.
     */
    const animateRelease = (velocity: Point) => {
        const props = getProps()
        const { dragElastic, dragTransition, dragSnapToOrigin: snap } = props
        const transition = {
            type: "inertia",
            bounceStiffness: dragElastic ? 200 : 1e6,
            bounceDamping: dragElastic ? 40 : 1e7,
            timeConstant: 750,
            restDelta: 1,
            restSpeed: 10,
            ...dragTransition,
        } as any

        if (point && !snap) {
            release = point.release(velocity, transition)
        } else {
            release = Promise.all(
                axes.map((axis) => {
                    if (!shouldDrag(axis)) return
                    const value = getAxisMotionValue(axis)
                    const current = toPixels(value.get(), axis)
                    // An edge the constraints don't set is left to the transition
                    const { min = transition.min, max = transition.max } =
                        snap === true || snap === axis
                            ? { min: 0, max: 0 }
                            : (constraints && constraints[axis]) || {}
                    return value.start(
                        animateMotionValue(
                            axis,
                            value,
                            [current, current],
                            {
                                ...transition,
                                min,
                                max,
                                velocity: velocity[axis],
                            },
                            visualElement
                        )
                    )
                })
            )
        }
        const current = release
        release.then(
            () => release === current && getProps().onDragTransitionEnd?.()
        )
    }

    /**
     * The element's layout box: without its transform, and with the
     * scroll offsets of its ancestors added, so scrolling doesn't move it.
     */
    let layout: Box | undefined
    const measureLayout = (): Box => {
        const element = visualElement.current as HTMLElement
        const { x, y } = measureUntransformed()
        let sx = 0
        let sy = 0
        for (let e = element.parentElement; e; e = e.parentElement) {
            sx += e.scrollLeft
            sy += e.scrollTop
        }
        return {
            x: { min: x.min + sx, max: x.max + sx },
            y: { min: y.min + sy, max: y.max + sy },
        }
    }

    const shiftBy = (shift: number, axis: DragAxis) => {
        if (shift && shouldDrag(axis)) {
            const value = getAxisMotionValue(axis)
            origin[axis] -= shift
            value.set(toPixels(value.get(), axis) - shift)
        }
    }

    const stopDragging = () => {
        activeDrags.delete(visualElement)
        controls.isDragging = false
        unlock?.()
        unlock = undefined
        visualElement.animationState_?.setActive("whileDrag", false)
    }

    const onMove = (event: PointerEvent, info: PanInfo) => {
        const { offset, delta } = info
        // During a pinch, follow it, then carry on from where it left off
        const isPinching = pinching.elements_.size
        if (isPinching || pinches !== pinching.count_) {
            base.x = offset.x - (isPinching ? 0 : delta.x)
            base.y = offset.y - (isPinching ? 0 : delta.y)
            session!.reset_()
            if (isPinching) return
            pinches = pinching.count_
            state === 1 && readOrigin()
        }

        const props = getProps()

        if (!state) {
            if (!props.dragPropagation) {
                unlock = setDragLock(props.drag as true | DragAxis)
                if (!unlock) {
                    state = 2
                    return
                }
            }
            state = 1
            dragging = props.drag
            controls.isDragging = true
            activeDrags.set(visualElement, controls)
            layout = measureLayout()
            resolveConstraints()
            readOrigin()
            const { dragConstraints } = props
            if (typeof dragConstraints === "function") {
                const result: any = dragConstraints({
                    getProps,
                    getAxisMotionValue,
                    originPoint: { ...origin },
                })
                result?.move
                    ? (point = result)
                    : result &&
                      (constraints = {
                          x: { min: result.left, max: result.right },
                          y: { min: result.top, max: result.bottom },
                      })
            }
            props.dragDirectionLock && lockDirection(offset)
            visualElement.animationState_?.setActive("whileDrag", true)
            props.onDragStart?.(event, info)
        }

        if (state !== 1) return

        if (props.dragDirectionLock && !direction) {
            lockDirection(offset)
            if (!direction) return
        }

        axes.forEach((axis) => {
            if (shouldDrag(axis)) {
                const value = origin[axis] + offset[axis] - base[axis]
                point
                    ? (point[axis] = value)
                    : getAxisMotionValue(axis).set(
                          applyConstraints(value, axis)
                      )
            }
        })
        point?.move()

        props.onDrag?.(event, info)
    }

    const onEnd = (event: PointerEvent, info: PanInfo) => {
        if (state !== 1) return
        stopDragging()
        const props = getProps()
        const momentum = props.dragMomentum !== false
        animateRelease({
            x: momentum && shouldDrag("x") ? info.velocity.x : 0,
            y: momentum && shouldDrag("y") ? info.velocity.y : 0,
        })
        /**
         * After the frame that renders the release, so a layout change it
         * makes starts from there.
         */
        const { onDragEnd } = props
        onDragEnd && frame.postRender(() => onDragEnd(event, info))
    }

    const onSessionEnd = () => {
        // A press that stopped a release animation without dragging
        state !== 1 && interrupted && animateRelease({ x: 0, y: 0 })
        reset()
    }

    const reset = () => {
        session = point = dragging = undefined
        direction = null
        state = base.x = base.y = 0
    }

    const controls: DragControlsState = {
        isDragging: false,
        start_: (event, snapToCursor, threshold) => {
            // A new press ends the gesture of an earlier pointer
            session?.finish_(event)
            release = undefined
            interrupted = false
            pinches = pinching.count_
            axes.forEach((axis) => {
                const value =
                    shouldDrag(axis) && getAxisMotionValue(axis, false)
                if (value) {
                    interrupted ||= value.isAnimating()
                    value.stop()
                }
            })

            const element = visualElement.current as Element
            session = createPanSession(
                event,
                {
                    onSessionStart: (_, { point: pressed }) => {
                        if (!snapToCursor) return
                        const box = visualElement.measureViewportBox()
                        axes.forEach((axis) => {
                            if (shouldDrag(axis)) {
                                const value = getAxisMotionValue(axis)
                                value.set(
                                    toPixels(value.get(), axis) +
                                        pressed[axis] -
                                        (axis === "x" ? scrollX : scrollY) -
                                        (box[axis].min + box[axis].max) / 2
                                )
                            }
                        })
                    },
                    onMove,
                    onEnd,
                    onSessionEnd,
                },
                {
                    element,
                    transformPagePoint: getProps().transformPagePoint,
                    threshold,
                }
            )
        },
        end_: () => session?.finish_(),
        stop_: () => {
            session?.end_()
            reset()
            stopDragging()
            release = undefined
            axes.forEach((axis) => getAxisMotionValue(axis, false)?.stop())
        },
        addListeners_: () => {
            const element = visualElement.current as any
            const onPointerDown = (event: PointerEvent) => {
                const { drag, dragListener } = getProps()
                drag &&
                    dragListener !== false &&
                    event.isPrimary !== false &&
                    !event.button &&
                    !isTextInput(event.target, element) &&
                    controls.start_(event)
            }

            /**
             * Element constraints follow size changes, keeping the
             * element's relative position within them.
             */
            const onResize = () => {
                if (controls.isDragging) return
                const prev = constraints
                resolveConstraints()
                prev &&
                    constraints &&
                    axes.forEach((axis) => {
                        const { min, max } = prev[axis]
                        const next = (constraints as any)[axis] as Range
                        const value = getAxisMotionValue(axis, false)
                        if (
                            value &&
                            max! > min! &&
                            next.min !== undefined &&
                            next.max !== undefined
                        ) {
                            value.set(
                                mixNumber(
                                    next.min,
                                    next.max,
                                    (toPixels(value.get(), axis) - min!) /
                                        (max! - min!)
                                )
                            )
                        }
                    })
            }

            /**
             * Constraints are measured, and their element observed, in the
             * next frame's read step: a constraints ref to an ancestor is
             * only attached after the element's own effects ran.
             */
            /**
             * Element constraints are measured in the read step (this
             * frame's if it is running), with every other draggable's.
             */
            const queue = () => {
                if (getConstraintsElement()) {
                    measureJobs.set(element, onResize)
                    frame.read(measureAll, false, true)
                } else onResize()
            }
            let stopResize: VoidFunction = noop
            const measure = () => {
                const target = getConstraintsElement()
                target && (stopResize = resize([element, target], queue))
                queue()
            }
            frame.read(measure)
            const stopWindowResize = resize(queue)
            element.addEventListener("pointerdown", onPointerDown)

            /**
             * When the element's layout moves during a drag (a layout
             * animation), keep it under the pointer.
             */
            const stopLayout = visualElement.on(
                "LayoutMeasure",
                (layout: Box, prev?: Box) =>
                    controls.isDragging &&
                    prev &&
                    axes.forEach((axis) =>
                        shiftBy(layout[axis].min - prev[axis].min, axis)
                    )
            )

            return () => {
                cancelFrame(measure)
                measureJobs.delete(element)
                stopLayout()
                stopResize()
                stopWindowResize()
                element.removeEventListener("pointerdown", onPointerDown)
            }
        },
        getAxisMotionValue_: getAxisMotionValue,
        relayout_: (keep) => {
            if (!controls.isDragging || !visualElement.current) return
            const prev = layout
            layout = measureLayout()
            !keep &&
                prev &&
                axes.forEach((axis) =>
                    shiftBy(layout![axis].min - prev[axis].min, axis)
                )
        },
    }

    return controls
}
