import type { MotionValue } from "../value"
import { placePoint, project, unprojectPoint, type Point2 } from "./math"
import type { PoseLayout } from "./pose"
import { solve, type Bounds } from "./solve"

/**
 * A grip on an arrangement, from a surface. Given a pointer in the
 * parent's pixels, it returns the values that put the arrangement under
 * it, without writing them.
 */
export interface Grip {
    move(point: Point2): number[] | undefined
}

export interface GrabOptions {
    /**
     * The index of the item under the pointer, or `-1` for a gap.
     */
    index: number

    /**
     * The gesture began on another surface or arrangement, and carries
     * on here. Continue from where the pointer is, without a jump.
     */
    continuing?: boolean

    /**
     * Hard limits of each value. Elastic values aren't bound, so the
     * drag can tug past their limits.
     */
    bounds?: Bounds
}

/**
 * How the pointer moves through an arrangement.
 *
 * @public
 */
export interface Surface {
    grab(
        layout: PoseLayout,
        point: Point2,
        options: GrabOptions
    ): Grip | undefined

    /**
     * Release the values with the gesture's velocity, if the surface has
     * its own physics, like a sphere's spin.
     */
    release?(layout: PoseLayout, velocity: number[]): boolean | void
}

/**
 * Where a point on item `index`'s face, `[u, v]` from its centre, is
 * shown for candidate `values`, in the parent's pixels.
 */
export const facePoint = (
    layout: PoseLayout,
    index: number,
    u = 0,
    v = 0,
    shown = true
) => {
    /**
     * Follow the item, not its place in `elements`: `layout.items()` can
     * reorder the items or move a window under a held pointer. An item
     * that left the window keeps its index in the whole collection.
     */
    const el = layout.elements[index]
    const item = index + layout.first
    return (values: number[]) => {
        const { elements } = layout
        let i = elements[index] === el ? index : elements.indexOf(el)
        if (i < 0) i = item - layout.first
        const p = shown ? layout.shown(i, values) : layout.at(i, values)
        const slot = layout.slot(Math.max(0, Math.min(elements.length - 1, i)))
        return p ? project(placePoint(p, slot, u, v), layout.camera()) : null
    }
}

/**
 * The item whose centre is shown nearest `point`.
 */
function nearest(layout: PoseLayout, point: Point2, values: number[]) {
    let index = -1
    let distance = Infinity
    layout.elements.forEach((_, i) => {
        const p = facePoint(layout, i)(values)
        const d = p ? Math.hypot(p.x - point.x, p.y - point.y) : Infinity
        if (d < distance) {
            distance = d
            index = i
        }
    })
    return index
}

/**
 * The default surface: the grabbed point of the grabbed item follows
 * the pointer, wherever `at()` takes it. Each move solves `at()`
 * backwards from the last solution, so it follows shelves, helices,
 * curves and spheres alike.
 *
 * A press between items, or a gesture that carries on from another
 * arrangement, moves the nearest item by as much as the pointer moves.
 */
export const items: Surface = {
    grab(layout, point, { index, continuing, bounds }) {
        let seed = layout.read()
        if (!layout.values.length) return

        let sample
        let offset = { x: 0, y: 0 }
        const pose = index >= 0 && !continuing && layout.shown(index, seed)
        const face =
            pose &&
            unprojectPoint(pose, layout.slot(index), point, layout.camera())

        if (face) {
            sample = facePoint(layout, index, face[0], face[1])
        } else {
            index = nearest(layout, point, seed)
            if (index < 0) return
            /**
             * Follow the destination, not a transition between
             * arrangements, so the grip doesn't drift as it plays.
             */
            sample = facePoint(layout, index, 0, 0, !continuing)
            const anchor = sample(seed)
            if (!anchor) return
            offset = { x: anchor.x - point.x, y: anchor.y - point.y }
        }

        return {
            move: (p) =>
                (seed = solve(
                    sample,
                    { x: p.x + offset.x, y: p.y + offset.y },
                    seed,
                    bounds
                )),
        }
    },
}

export interface PlaneOptions {
    /**
     * The axis of the pointer that moves the value, or `"both"` for an
     * arrangement of two values. Defaults to `"x"`.
     */
    axis?: "x" | "y" | "both"

    /**
     * How far, in pixels, the pointer moves to change the value by `1`.
     * Positive moves content with the pointer. A number, a motion value
     * or a function, read as each gesture starts.
     */
    distance?: number | MotionValue<number> | (() => number)
}

/**
 * A flat surface: the pointer moves the value in proportion, whatever
 * shape the arrangement draws. A helix can scroll like a shelf.
 *
 * ```javascript
 * const helix = {
 *     value: pages,
 *     surface: plane({ axis: "x", distance: pitch }),
 *     at: helixPoint,
 * }
 * ```
 *
 * @public
 */
export function plane({
    axis = "x",
    distance = 1,
}: PlaneOptions = {}): Surface {
    const axes: ("x" | "y")[] = axis === "both" ? ["x", "y"] : [axis]
    return {
        grab(layout, origin, { bounds }) {
            const step =
                typeof distance === "number"
                    ? distance
                    : typeof distance === "function"
                    ? distance()
                    : distance.get()
            const start = layout.read()
            if (!step || start.length !== axes.length) return
            return {
                move: (p) =>
                    start.map((v, i) => {
                        const n = v - (p[axes[i]] - origin[axes[i]]) / step
                        const b = bounds?.[i]
                        return b ? Math.min(b[1], Math.max(b[0], n)) : n
                    }),
            }
        },
    }
}
