import type { Point2 } from "../pose/math"
import type { PointerSegment } from "./pointer"

/**
 * A segment entering a rectangle.
 *
 * @public
 */
export interface RectHit {
    index: number
    /**
     * How far along the segment the entry is, from 0 to 1.
     */
    fraction: number
    time: number
    clientX: number
    clientY: number
}

interface Rect {
    left: number
    top: number
    right: number
    bottom: number
}

/**
 * The rectangles a segment enters, in the order it enters them. Rects
 * are in viewport pixels, as from `getBoundingClientRect()`, so measure
 * them once rather than for every segment. A segment that starts inside
 * a rectangle doesn't enter it.
 *
 * ```javascript
 * const rects = cells.map((cell) => cell.getBoundingClientRect())
 *
 * pen.on("segment", (segment) => {
 *     for (const { index } of hits(segment, rects)) light(cells[index])
 * })
 * ```
 *
 * @public
 */
export function hits({ from, to }: PointerSegment, rects: Rect[]): RectHit[] {
    const x = from.clientX
    const y = from.clientY
    const dx = to.clientX - x
    const dy = to.clientY - y
    const entries: RectHit[] = []

    rects.forEach(({ left, right, top, bottom }, index) => {
        let enter = 0
        let exit = Infinity
        if (dx) {
            const a = (left - x) / dx
            const b = (right - x) / dx
            enter = Math.max(enter, Math.min(a, b))
            exit = Math.max(a, b)
        } else if (x < left || x > right) return
        if (dy) {
            const a = (top - y) / dy
            const b = (bottom - y) / dy
            enter = Math.max(enter, Math.min(a, b))
            exit = Math.min(exit, Math.max(a, b))
        } else if (y < top || y > bottom) return

        if (enter > 0 && enter <= 1 && enter < exit) {
            entries.push({
                index,
                fraction: enter,
                time: from.time + (to.time - from.time) * enter,
                clientX: x + dx * enter,
                clientY: y + dy * enter,
            })
        }
    })

    return entries.sort((a, b) => a.fraction - b.fraction)
}

/**
 * Whether two convex polygons overlap. Points go around each polygon in
 * order, either direction. Touching counts. Pass the corners from
 * `corners()` and a selection rectangle to select items as they move.
 *
 * @public
 */
export function intersects(a: Point2[], b: Point2[]): boolean {
    if (a.length < 3 || b.length < 3) return false
    return !separated(a, b) && !separated(b, a)
}

/**
 * Whether an edge of `a` separates the polygons.
 */
function separated(a: Point2[], b: Point2[]) {
    for (let i = 0; i < a.length; i++) {
        const p = a[i]
        const q = a[(i + 1) % a.length]
        const nx = q.y - p.y
        const ny = p.x - q.x
        if (!nx && !ny) continue
        let minA = Infinity,
            maxA = -Infinity,
            minB = Infinity,
            maxB = -Infinity
        for (const { x, y } of a) {
            const d = x * nx + y * ny
            minA = Math.min(minA, d)
            maxA = Math.max(maxA, d)
        }
        for (const { x, y } of b) {
            const d = x * nx + y * ny
            minB = Math.min(minB, d)
            maxB = Math.max(maxB, d)
        }
        if (maxA < minB || maxB < minA) return true
    }
    return false
}

/**
 * Every time a moving point enters a moving quadrilateral during one
 * step, as fractions of the step.
 *
 * `start` and `end` are the quad's four corners in order, as
 * `[x0, y0, x1, y1, ...]`, at the start and end of the step; `from` and
 * `to` are the point. Corners and point move in straight lines, so each
 * edge's side test is quadratic in time. Its roots split the step into
 * intervals that are wholly inside or outside, so short crossings are
 * found without substeps.
 *
 * With `press`, returns `[0]` if the point starts inside.
 */
export function sweep() {
    const sides = new Float64Array(12)
    const cuts: number[] = []
    const cut = (t: number) => {
        if (t > 1e-9 && t <= 1 + 1e-9) cuts.push(Math.min(1, t))
    }
    const inside = (t: number) => {
        let sign = 0
        for (let i = 0; i < 12; i += 3) {
            const d = (sides[i] * t + sides[i + 1]) * t + sides[i + 2]
            if (sign * d < 0) return false
            if (d) sign = d
        }
        return sign !== 0
    }

    return (
        start: ArrayLike<number>,
        end: ArrayLike<number>,
        from: Point2,
        to: Point2,
        press?: boolean
    ): number[] => {
        cuts.length = 0
        for (let i = 0; i < 4; i++) {
            const j = i * 2
            const k = (j + 2) % 8
            const x = start[k] - start[j]
            const y = start[k + 1] - start[j + 1]
            const dx = end[k] - end[j] - x
            const dy = end[k + 1] - end[j + 1] - y
            const u = from.x - start[j]
            const v = from.y - start[j + 1]
            const du = to.x - end[j] - u
            const dv = to.y - end[j + 1] - v
            const a = dx * dv - dy * du
            const b = x * dv - y * du + dx * v - dy * u
            const c = x * v - y * u
            sides[i * 3] = a
            sides[i * 3 + 1] = b
            sides[i * 3 + 2] = c
            if (Math.abs(a) < 1e-9) {
                if (b) cut(-c / b)
            } else {
                const discriminant = b * b - 4 * a * c
                if (discriminant <= 0) continue
                const root = Math.sqrt(discriminant)
                /**
                 * The sign that avoids subtracting near-equal numbers.
                 */
                const q = -0.5 * (b + (b < 0 ? -root : root))
                cut(q / a)
                cut(c / q)
            }
        }
        if (press) return inside(0) ? [0] : []
        if (!cuts.length) return []

        cuts.sort((a, b) => a - b)
        let within = inside(0)
        let count = 0
        for (let i = 0; i < cuts.length; i++) {
            const t = cuts[i]
            while (cuts[i + 1] - t < 1e-9) i++
            /**
             * Test the interval after the cut. Grazing a corner without
             * going in isn't an entry.
             */
            const after = inside(
                t === 1 ? 1 + 1e-9 : (t + (cuts[i + 1] ?? 1)) / 2
            )
            if (!within && after) cuts[count++] = t
            within = after
        }
        cuts.length = count
        return cuts.slice()
    }
}
