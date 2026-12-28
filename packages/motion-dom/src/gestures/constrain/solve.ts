import type { Axis, BoundingBox, Point } from "motion-utils"

/**
 * The geometry behind `constrain()`, separate from measuring the DOM, so
 * it runs anywhere (for instance in Node, with measurements taken in a
 * browser). Nothing here reads or changes the page.
 */

/**
 * Which box element constraints keep inside the constraining element.
 *
 * - `"layout"`: the element's box without its transform, as drag
 *   constraints have always measured it.
 * - `"visual"`: the box as drawn, scaled and rotated (around the
 *   element's centre, the default `transform-origin`).
 *
 * @public
 */
export type ConstraintsType = "layout" | "visual"

/**
 * @public
 */
export interface ConstraintsTransform {
    scale: number
    rotate: number
}

/**
 * @public
 */
export interface ConstraintsAlign {
    x?: number
    y?: number
}

/**
 * A box in page coordinates, as `getBoundingClientRect()` returns it.
 *
 * @public
 */
export interface ConstraintsBox {
    left: number
    top: number
    width: number
    height: number
}

/**
 * What element constraints are calculated from. `bounds.measure()`
 * returns them, and `constrain(measurements)` calculates constraints
 * from them without a page.
 *
 * @public
 */
export interface ConstraintsMeasurements {
    /**
     * The element's layout box: where it is without its transform (no
     * `x`, `y`, `scale` or `rotate`).
     */
    element: ConstraintsBox

    /**
     * The box of the element it's kept within.
     */
    frame: ConstraintsBox
}

/**
 * Limits along two perpendicular axes: `x` along (cos, sin) and `y`
 * along (-sin, cos). Usually these are the page's x and y axes, but a
 * rotated element covering its frame is limited along its own axes.
 */
export interface ConstraintsRegion {
    cos: number
    sin: number
    x: Partial<Axis>
    y: Partial<Axis>
}

export const isMeasurements = (
    value: unknown
): value is ConstraintsMeasurements =>
    !!value && typeof value === "object" && "frame" in value

export const toRegion = ({
    left,
    right,
    top,
    bottom,
}: Partial<BoundingBox>): ConstraintsRegion => ({
    cos: 1,
    sin: 0,
    x: { min: left, max: right },
    y: { min: top, max: bottom },
})

/**
 * Map a point onto the region's axes, apply `fn` to each, and map it back.
 */
export const alongRegion = (
    { cos, sin, x, y }: ConstraintsRegion,
    point: Point,
    fn: (value: number, limits: Partial<Axis>, axis: "x" | "y") => number
): Point => {
    const p = fn(point.x * cos + point.y * sin, x, "x")
    const q = fn(point.y * cos - point.x * sin, y, "y")
    return { x: p * cos - q * sin, y: p * sin + q * cos }
}

/**
 * The limits along one axis that keep a box of half-length `half`, whose
 * layout centre is at `centre`, between `min` and `max`. If the box is
 * longer than the space, they flip, so it covers the space instead. If
 * it's shorter and `align` is set, it's held at that point between them.
 */
const axisLimits = (
    min: number,
    max: number,
    half: number,
    centre: number,
    align?: number
) => {
    const a = min + half - centre
    const b = max - half - centre
    if (a > b) return [b, a]
    if (align === undefined) return [a, b]
    const held = a + (b - a) * align
    return [held, held]
}

/**
 * The region `x`/`y` can move within, for measurements at a scale and
 * rotation.
 */
export function solveRegion(
    { element, frame }: ConstraintsMeasurements,
    { scale = 1, rotate = 0 }: Partial<ConstraintsTransform>,
    type: ConstraintsType = "visual",
    align?: number | ConstraintsAlign
): ConstraintsRegion {
    const { x: alignX, y: alignY } =
        typeof align === "number" ? { x: align, y: align } : align || {}
    const { width, height } = element
    const centreX = element.left + width / 2
    const centreY = element.top + height / 2
    const left = frame.left
    const top = frame.top
    const right = left + frame.width
    const bottom = top + frame.height

    const visual = type === "visual"
    const s = visual ? scale : 1
    const angle = visual ? (rotate * Math.PI) / 180 : 0
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const absCos = Math.abs(cos)
    const absSin = Math.abs(sin)

    /**
     * Half the size of the box around the scaled, rotated element.
     */
    const halfX = ((width * absCos + height * absSin) * s) / 2
    const halfY = ((width * absSin + height * absCos) * s) / 2

    /**
     * A rotated element larger than its frame covers it when all four of
     * the frame's corners are inside it: limits along the element's own
     * axes. If it's too small to cover the frame at this angle, it's
     * centred along that axis.
     */
    if (
        absSin > 1e-6 &&
        absCos > 1e-6 &&
        2 * halfX >= right - left &&
        2 * halfY >= bottom - top
    ) {
        const along = (u: number, v: number, half: number) => {
            const projections = [
                [left, top],
                [right, top],
                [left, bottom],
                [right, bottom],
            ].map(([px, py]) => (px - centreX) * u + (py - centreY) * v)
            let min = Math.max(...projections) - half
            let max = Math.min(...projections) + half
            if (min > max) min = max = (min + max) / 2
            return { min, max }
        }

        return {
            cos,
            sin,
            x: along(cos, sin, (width * s) / 2),
            y: along(-sin, cos, (height * s) / 2),
        }
    }

    const [l, r] = axisLimits(left, right, halfX, centreX, alignX)
    const [t, b] = axisLimits(top, bottom, halfY, centreY, alignY)

    return toRegion({ left: l, right: r, top: t, bottom: b })
}

/**
 * The box on x/y around a region.
 */
export function regionBox({
    cos,
    sin,
    x,
    y,
}: ConstraintsRegion): Partial<BoundingBox> {
    if (!sin) {
        return { left: x.min, right: x.max, top: y.min, bottom: y.max }
    }

    const corners = [x.min!, x.max!].flatMap((p) =>
        [y.min!, y.max!].map((q) => ({
            x: p * cos - q * sin,
            y: p * sin + q * cos,
        }))
    )
    const xs = corners.map((c) => c.x)
    const ys = corners.map((c) => c.y)

    return {
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
    }
}
