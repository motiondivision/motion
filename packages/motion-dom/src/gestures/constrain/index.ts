import type { BoundingBox, Point } from "motion-utils"
import type { ValueAnimationTransition } from "../../animation/types"
import { eachAxis } from "../../projection/utils/each-axis"
import type { VisualElement } from "../../render/VisualElement"
import type { MotionValue } from "../../value"
import type { MotionNodeOptions } from "../../node/types"
import type { ResolvedConstraints, ResolvedElastic } from "../drag/types"
import { applyConstraints } from "../drag/utils/constraints"
import {
    resolveElements,
    type ElementOrSelector,
} from "../../utils/resolve-elements"
import { getElementValues } from "../utils/element-values"
import {
    alongRegion,
    isMeasurements,
    regionBox,
    solveRegion,
    toRegion,
    type ConstraintsAlign,
    type ConstraintsMeasurements,
    type ConstraintsRegion,
    type ConstraintsTransform,
    type ConstraintsType,
} from "./solve"
import {
    constrainValue,
    type ValueConstraintOptions,
} from "../../value/constrain-value"
import {
    constraintsHooks,
    elementConstraints,
    removeElementConstraints,
    setElementConstraints,
} from "./store"

export {
    elementConstraints,
    removeElementConstraints,
    setElementConstraints,
} from "./store"
export type { ElementConstraints } from "./store"
export type {
    ConstraintsAlign,
    ConstraintsBox,
    ConstraintsMeasurements,
    ConstraintsRegion,
    ConstraintsTransform,
    ConstraintsType,
} from "./solve"
export type {
    ValueConstraintOptions,
    ValueLimits,
} from "../../value/constrain-value"

/**
 * Returns the `x`/`y` limits for a scale and rotation.
 *
 * @public
 */
export type ConstraintsFunction = (
    transform: ConstraintsTransform
) => Partial<BoundingBox>

/**
 * What constraints keep an element within: an element (or a ref to one),
 * `top`/`left`/`right`/`bottom` limits for `x`/`y` in pixels, or a
 * function that returns them for a scale and rotation.
 *
 * @public
 */
export type ConstraintsTarget =
    | Element
    | { current: Element | null }
    | Partial<BoundingBox>
    | ConstraintsFunction
    | ConstraintsMeasurements

/**
 * @public
 */
export interface ConstrainOptions {
    /**
     * Which box element constraints keep within the constraining element.
     * Defaults to `"visual"`.
     */
    type?: ConstraintsType

    /**
     * Where to hold the element along an axis where it's smaller than the
     * constraining element, from `0` (the start edge) to `1` (the end
     * edge). For example, `0.5` keeps a photo narrower than its frame
     * centred, instead of free to move within it. By default, it can move
     * anywhere inside.
     */
    align?: number | ConstraintsAlign
}

/**
 * Constraints measured for an element.
 *
 * @public
 */
export interface Constraints {
    /**
     * The `x`/`y` limits, in pixels, at a scale and rotation (by default
     * `1` and `0`). For example, where a double-tap zoom can move to.
     * Like `resolve()`, it changes nothing, so it can check hypothetical
     * transforms.
     */
    at(transform?: Partial<ConstraintsTransform>): Partial<BoundingBox>

    /**
     * The nearest `x`/`y` inside the limits at a scale and rotation (by
     * default `1` and `0`). For example, where a double-tap zoom should
     * move the photo so the tapped point stays as close to the pointer as
     * it can:
     *
     * ```javascript
     * animate(photo, { scale: 2, ...bounds.resolve({ x, y }, { scale: 2 }) })
     * ```
     */
    resolve(
        point: Partial<Point>,
        transform?: Partial<ConstraintsTransform>
    ): Point

    /**
     * Measure the element and the constraining element again, and return
     * the measurements. Gestures call this as they start. Measurements
     * can be passed to `constrain()` to calculate the same limits without
     * a page, for instance in Node:
     *
     * ```javascript
     * const bounds = constrain(measurements, { align: 0.5 })
     * bounds.resolve({ x: 100, y: 50 }, { scale: 2 })
     * ```
     */
    measure(): ConstraintsMeasurements | undefined

    /**
     * These constraints for one element. Queries on constraints created
     * without an element, like `constrain(viewer)`, apply to the element
     * a gesture uses them on. If they're shared by several, or no gesture
     * has used them yet, query one element with `for()`:
     *
     * ```javascript
     * bounds.for(photo).resolve({ x: 100 }, { scale: 2 })
     * ```
     */
    for(element: Element): Constraints
}

/**
 * The scale and rotation a pinch is settling at, by element, so a drag
 * released mid-settle aims for the limits it will end up with.
 */
export const settleTransforms = new WeakMap<Element, ConstraintsTransform>()

export const isConstraints = (value: unknown): value is Bounds =>
    !!value && typeof value === "object" && "region" in value

export const isElement = (value: unknown): value is Element =>
    !!value && typeof value === "object" && "getBoundingClientRect" in value

const toPixels = (value: unknown) => parseFloat(value as string) || 0

/**
 * The parts of a drag that constraints following the element's scale and
 * rotation read and set. They live here, rather than in the drag, so only
 * apps that use them include them.
 */
export interface DragHost {
    visualElement: VisualElement
    constraints: ResolvedConstraints | false
    elastic: ResolvedElastic
    originPoint: Point
    currentDirection: "x" | "y" | null
    point?: unknown
    readProps(): MotionNodeOptions
    getAxisMotionValue(axis: "x" | "y"): MotionValue<number>
    startAxisValueAnimation(
        axis: "x" | "y",
        transition: ValueAnimationTransition<number>,
        target?: number
    ): Promise<void>
}

/**
 * Constraints with the internals gestures use.
 */
export interface Bounds extends Constraints {
    /**
     * Set a drag's constraints to the limits at the element's latest
     * scale and rotation, or on release, those a pinch is settling at.
     * Measures first if `measure` is set.
     */
    limit(drag: DragHost, isRelease?: boolean, measure?: boolean): true

    /**
     * Follow the scale (pinch can change it mid-drag) and move the drag
     * within the limits. A rotated element covering its frame is limited
     * along its own axes, so both axes are constrained together. Returns
     * whether it moved the element: a point constraint moves it itself.
     */
    drag(drag: DragHost, offset: Point): boolean

    /**
     * Set the limits for a drag's release. Limits along a rotated
     * element's own axes aren't a box on x/y, which inertia needs, so
     * spring to where momentum would carry it, inside them, instead.
     * Returns that animation, or nothing when inertia can run.
     */
    release(
        drag: DragHost,
        velocity: (axis: "x" | "y") => number,
        snapToOrigin?: unknown
    ): Promise<unknown> | undefined

    region(transform: Partial<ConstraintsTransform>): ConstraintsRegion

    /**
     * Apply the limits, and elastic past them, to a point.
     */
    constrain(
        point: Point,
        transform: Partial<ConstraintsTransform>,
        elastic?: ResolvedElastic
    ): Point

    /**
     * Where a point shown with elastic would be without it.
     */
    /**
     * These constraints for `element`. Constraints created without an
     * element create a copy for each element a gesture uses them on.
     */
    bind(element: Element, getXY: () => [unknown, unknown]): Bounds

    /**
     * A gesture on `element` has stopped using these constraints. The
     * copy for it is dropped once none use it.
     */
    unbind(element: Element): void

    unconstrain(
        point: Point,
        transform: Partial<ConstraintsTransform>,
        elastic: ResolvedElastic
    ): Point
}

/**
 * Create the constraints for `element`. `getXY` returns the element's
 * `x`/`y` when measuring.
 *
 * Element constraints are measured once (on the first `at()`, or when
 * `measure()` is called, as gestures do when they start). After that, the
 * limits at any scale and rotation are calculated without reading the
 * DOM.
 */
export function createBounds(
    element: Element | undefined,
    target: ConstraintsTarget,
    type: ConstraintsType = "visual",
    getXY: () => [unknown, unknown],
    align?: number | ConstraintsAlign
): Bounds {
    /**
     * The measurements the limits are calculated from: supplied as the
     * target, or measured from the page.
     */
    let measured: ConstraintsMeasurements | undefined

    const resolveTarget = () =>
        target && "current" in target ? target.current : target

    /**
     * Without an element, a copy for each element a gesture uses them on.
     */
    const copies = new Map<Element, Bounds>()
    const users = new Map<Element, number>()

    /**
     * Without an element, the one copy queries apply to.
     */
    const only = () => {
        if (copies.size !== 1) {
            throw new Error(
                copies.size
                    ? "These constraints are shared by more than one element. Query one with bounds.for(element)."
                    : "These constraints don't know which element they keep in yet. Pass them to drag() or pinch() first, or query with bounds.for(element)."
            )
        }
        return copies.values().next().value as Bounds
    }

    /**
     * The element's scale and rotation. On release, those a pinch is
     * settling at, rather than those it's passing through.
     */
    const transformOf = (
        { visualElement }: DragHost,
        isRelease?: boolean
    ): ConstraintsTransform =>
        (isRelease &&
            settleTransforms.get(visualElement.current as Element)) || {
            scale: visualElement.getValue("scale", 1).get(),
            rotate: visualElement.getValue("rotate", 0).get(),
        }

    /**
     * Whether a drag moves along an axis, as drag decides it.
     */
    const moves = (drag: DragHost, axis: "x" | "y") => {
        const allowed = drag.readProps().drag
        const { currentDirection } = drag
        return (
            (allowed === true || allowed === axis) &&
            (currentDirection === null || currentDirection === axis)
        )
    }

    const bounds: Bounds = {
        limit(drag, isRelease, measure) {
            measure && bounds.measure()
            const { left, right, top, bottom } = bounds.at(
                transformOf(drag, isRelease)
            )
            drag.constraints = {
                x: { min: left, max: right },
                y: { min: top, max: bottom },
            }
            return true
        },
        drag(drag, offset) {
            bounds.limit(drag)
            if (drag.point) return false

            /**
             * An axis that doesn't move stays where the drag started it,
             * which drag has converted to pixels, so a CSS value like
             * "20px" never enters the calculation.
             */
            const point = { x: 0, y: 0 }
            eachAxis((axis) => {
                point[axis] =
                    drag.originPoint[axis] +
                    (moves(drag, axis) ? offset[axis] : 0)
            })
            const transform = transformOf(drag)
            const shown = bounds.constrain(point, transform, drag.elastic)

            /**
             * Leave an axis that doesn't move alone, unless limits along a
             * rotated element's own axes move both together.
             */
            const joint = !!bounds.region(transform).sin
            eachAxis(
                (axis) =>
                    (joint || moves(drag, axis)) &&
                    drag.getAxisMotionValue(axis).set(shown[axis])
            )
            return true
        },
        release(drag, velocity, snapToOrigin) {
            const transform = transformOf(drag, true)
            if (snapToOrigin || !bounds.region(transform).sin) {
                bounds.limit(drag, true)
                return
            }

            const point = { x: 0, y: 0 }
            eachAxis((axis) => {
                point[axis] =
                    drag.getAxisMotionValue(axis).get() + 0.2 * velocity(axis)
            })
            const target = bounds.constrain(point, transform)

            /**
             * Drag releases with inertia: with both limits at the target,
             * it springs straight there.
             */
            return Promise.all(
                eachAxis((axis) =>
                    drag.startAxisValueAnimation(
                        axis,
                        {
                            type: "inertia",
                            min: target[axis],
                            max: target[axis],
                            power: 0,
                            bounceStiffness: 200,
                            bounceDamping: 40,
                            velocity: velocity(axis),
                        },
                        target[axis]
                    )
                )
            )
        },
        bind(el, xy) {
            if (element) return bounds
            let copy = copies.get(el)
            if (!copy) {
                copy = createBounds(el, target, type, xy, align)
                copies.set(el, copy)
            }
            users.set(el, (users.get(el) || 0) + 1)
            return copy
        },
        unbind(el) {
            const count = (users.get(el) || 0) - 1
            if (count > 0) return void users.set(el, count)
            users.delete(el)
            copies.delete(el)
        },
        for(el) {
            if (element) return bounds
            return (
                copies.get(el) ||
                createBounds(
                    el,
                    target,
                    type,
                    () => {
                        const [, , x, y] = getElementValues(el)
                        return [x.get(), y.get()]
                    },
                    align
                )
            )
        },
        measure() {
            const constraint = resolveTarget()
            if (isMeasurements(constraint)) return constraint
            if (!isElement(constraint)) return

            if (!element) {
                if (copies.size === 1) return only().measure()
                copies.forEach((copy) => copy.measure())
                return
            }

            const box = element.getBoundingClientRect()
            const [x, y] = getXY()
            const width = (element as HTMLElement).offsetWidth ?? box.width
            const height = (element as HTMLElement).offsetHeight ?? box.height

            /**
             * Scale and rotation pivot around the centre, so the layout
             * box is centred on the drawn box's centre, less x/y.
             */
            const frameBox = constraint.getBoundingClientRect()
            return (measured = {
                element: {
                    left: box.left + (box.width - width) / 2 - toPixels(x),
                    top: box.top + (box.height - height) / 2 - toPixels(y),
                    width,
                    height,
                },
                frame: {
                    left: frameBox.left,
                    top: frameBox.top,
                    width: frameBox.width,
                    height: frameBox.height,
                },
            })
        },
        region(transform) {
            const constraint = resolveTarget()

            if (typeof constraint === "function") {
                const { scale = 1, rotate = 0 } = transform
                return toRegion(constraint({ scale, rotate }))
            }

            if (isMeasurements(constraint)) {
                return solveRegion(constraint, transform, type, align)
            }

            if (!isElement(constraint)) return toRegion(constraint || {})
            if (!element) return only().region(transform)

            const m = measured || bounds.measure()
            return m ? solveRegion(m, transform, type, align) : toRegion({})
        },
        at(transform = {}) {
            return regionBox(bounds.region(transform))
        },
        resolve({ x = 0, y = 0 }, transform = {}) {
            return bounds.constrain({ x, y }, transform)
        },
        constrain(point, transform, elastic) {
            return alongRegion(
                bounds.region(transform),
                point,
                (v, limits, axis) =>
                    applyConstraints(v, limits, elastic?.[axis])
            )
        },
        unconstrain(point, transform, elastic) {
            return alongRegion(
                bounds.region(transform),
                point,
                (v, limits, axis) => {
                    const { min = -Infinity, max = Infinity } = limits
                    const limit = Math.min(max, Math.max(min, v))
                    const e = elastic[axis][v < limit ? "min" : "max"]
                    return e ? limit + (v - limit) / e : v
                }
            )
        },
    }

    return bounds
}

/**
 * Whether `constrain()`'s second argument is its options, so it was called
 * without an element. Elements are checked first, as a <div> has `align`.
 */
const isOptions = (value: unknown) =>
    value === undefined ||
    (!!value &&
        typeof value === "object" &&
        !isElement(value) &&
        ("type" in value || "align" in value))

/**
 * Create constraints to pass to gestures. Each gesture names the
 * constraints it uses, and gestures given the same constraints share
 * them:
 *
 * ```javascript
 * const bounds = constrain(viewer, { align: 0.5 })
 *
 * drag(photo, { constraints: bounds, surface: viewer })
 * pinch(photo, { constraints: bounds, surface: viewer })
 *
 * // Where a double-tap zoom to 2x should move the photo
 * bounds.resolve({ x: 100, y: 50 }, { scale: 2 })
 * ```
 *
 * With an element first, it's a shorthand that sets the constraints of
 * that element's `drag()` and `pinch()` gestures in one call. It's a shortcut for setting `constraints` on both, and like
 * those, replaces constraints set before. Returns the constraints:
 *
 * ```javascript
 * const bounds = constrain(photo, frame)
 *
 * drag(photo)
 * pinch(photo, { scale: { min: 1, max: 4 } })
 *
 * // Where a double-tap zoom to 2.5x can move the photo to
 * bounds.at({ scale: 2.5 })
 * ```
 *
 * Without an element, it creates constraints to pass to a gesture's
 * `constraints` (or React's `dragConstraints`). Each element a gesture
 * uses them on is measured separately:
 *
 * ```jsx
 * const bounds = useMemo(() => constrain(frameRef, { align: 0.5 }), [])
 *
 * <motion.img drag pinch dragConstraints={bounds} />
 * ```
 *
 * Constraints on an element only apply to gestures: `animate()` can still
 * move the element outside them.
 *
 * With a number, it creates a `MotionValue` that rests between `min` and
 * `max`. Every write to it, from `set()`, `animate()` or a gesture, is
 * clamped, or with `elastic`, stretched past the limit and sprung back:
 *
 * ```javascript
 * const x = constrain(0, { min: 0, max: 240, elastic: true })
 *
 * drag(thumb, { axis: "x", x })
 * styleEffect(thumb, { x })
 * ```
 *
 * @public
 */
export function constrain(
    init: number,
    options: ValueConstraintOptions
): MotionValue<number>
export function constrain(
    target: ConstraintsTarget,
    options?: ConstrainOptions
): Constraints
export function constrain(
    elementOrSelector: ElementOrSelector,
    target: ConstraintsTarget,
    options?: ConstrainOptions
): Constraints
export function constrain(
    elementOrTarget: number | ElementOrSelector | ConstraintsTarget,
    targetOrOptions?:
        | ConstraintsTarget
        | ConstrainOptions
        | ValueConstraintOptions,
    options?: ConstrainOptions
): Constraints | MotionValue<number> {
    if (typeof elementOrTarget === "number") {
        return constrainValue(
            elementOrTarget,
            targetOrOptions as ValueConstraintOptions
        )
    }

    if (isOptions(targetOrOptions)) {
        const { type = "visual", align } =
            (targetOrOptions as ConstrainOptions) || {}
        return createBounds(
            undefined,
            elementOrTarget as ConstraintsTarget,
            type,
            () => [0, 0],
            align
        )
    }

    const { type = "visual", align } = options || {}
    const element = resolveElements(elementOrTarget as ElementOrSelector)[0]
    const target = targetOrOptions as ConstraintsTarget
    const bounds = createBounds(
        element,
        target,
        type,
        () => {
            const [, , x, y] = getElementValues(element)
            return [x.get(), y.get()]
        },
        align
    )

    setElementConstraints(element, bounds, target, type, bounds)

    return bounds
}

/**
 * Share a drag's `dragConstraints` as the element's constraints when they
 * change, replacing any pinch() or constrain() set before.
 */
/**
 * A drag's constraints, after sharing its own if they've changed.
 */
/**
 * Drags whose listeners were removed. One can carry on (React can unmount
 * it mid-drag) but mustn't take up constraints again.
 */
const removed = new WeakSet<object>()

constraintsHooks.get = (drag) => {
    removed.has(drag) || constraintsHooks.sync!(drag)
    const element = drag.visualElement.current
    return element && elementConstraints.get(element)?.bounds
}

/**
 * Stop using constraints a gesture on `element` used.
 */
export const unbindConstraints = (element: Element, constraints: unknown) =>
    isConstraints(constraints) && constraints.unbind(element)

constraintsHooks.remove = (drag) => {
    const element = drag.visualElement.current
    unbindConstraints(element, drag.ownConstraints)
    drag.ownConstraints = undefined
    removed.add(drag)
    removeElementConstraints(element, drag)
}

constraintsHooks.sync = (drag) => {
    removed.delete(drag)
    const { dragConstraints } = drag.readProps()
    if (dragConstraints === drag.ownConstraints) return
    const element = drag.visualElement.current
    unbindConstraints(element, drag.ownConstraints)
    drag.ownConstraints = dragConstraints

    // A point constraint only applies to drag
    if (dragConstraints && typeof dragConstraints !== "function") {
        setElementConstraints(
            element,
            drag,
            dragConstraints,
            "layout",
            isConstraints(dragConstraints)
                ? dragConstraints.bind(element, () => [
                      drag.getAxisMotionValue("x").get(),
                      drag.getAxisMotionValue("y").get(),
                  ])
                : undefined
        )
    } else {
        // Without shared constraints, stop sharing those it set before
        removeElementConstraints(element, drag)
    }
}
