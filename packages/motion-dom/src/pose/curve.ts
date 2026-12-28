import type { MotionValue } from "../value"
import type { Pose } from "./math"

type Coordinate = number | MotionValue<number>

export interface CurvePoint {
    x: Coordinate
    y: Coordinate
}

/**
 * A path of cubic Bézier segments, from `curve()`.
 *
 * @public
 */
export interface Curve {
    /**
     * The length of the path, in pixels.
     */
    readonly length: number

    /**
     * The point `distance` pixels along the path, with `rotateZ` along
     * its tangent. Past either end, it carries on straight.
     */
    at(distance: number): Pose
}

const read = (c: Coordinate) => (typeof c === "number" ? c : c.get())

const resolution = 48

/**
 * A path through cubic Bézier segments: `[start, control, control, end,
 * control, control, end, ...]`. Coordinates can be motion values, so a
 * pose placed along it follows edits to its control points.
 *
 * ```javascript
 * const path = curve(points)
 * const ribbon = {
 *     value: pages,
 *     at: (i, p) => path.at(path.length / 2 + (i - p) * pitch.get()),
 * }
 * ```
 *
 * @public
 */
export function curve(points: CurvePoint[]): Curve {
    let key = ""
    let table: number[] = [0]
    let xy: number[] = []
    let turn: number[] = []

    /**
     * An arc-length table, rebuilt when a point moves. Reading the
     * coordinates here makes them dependencies of whatever reads the
     * curve.
     */
    function measure() {
        const p = points.map((point) => [read(point.x), read(point.y)])
        const next = p.join()
        if (next === key) return
        key = next
        table = [0]
        xy = [p[0][0], p[0][1]]
        turn = []
        for (let s = 0; s + 3 < p.length; s += 3) {
            const [a, b, c, d] = [p[s], p[s + 1], p[s + 2], p[s + 3]]
            /**
             * The tangent's angle from the derivative, unwrapped so that
             * neighbouring samples blend the short way round.
             */
            const tangent = (t: number) => {
                const k = 1 - t
                const w = [k * k, 2 * k * t, t * t]
                const dx =
                    w[0] * (b[0] - a[0]) +
                    w[1] * (c[0] - b[0]) +
                    w[2] * (d[0] - c[0])
                const dy =
                    w[0] * (b[1] - a[1]) +
                    w[1] * (c[1] - b[1]) +
                    w[2] * (d[1] - c[1])
                if (!dx && !dy) return
                let angle = (Math.atan2(dy, dx) * 180) / Math.PI
                const before = turn[turn.length - 1]
                if (before !== undefined) {
                    angle -= Math.round((angle - before) / 360) * 360
                }
                turn.push(angle)
            }
            if (!s) tangent(1e-6)
            for (let i = 1; i <= resolution; i++) {
                const t = i / resolution
                const k = 1 - t
                const w = [k * k * k, 3 * k * k * t, 3 * k * t * t, t * t * t]
                const x = w[0] * a[0] + w[1] * b[0] + w[2] * c[0] + w[3] * d[0]
                const y = w[0] * a[1] + w[1] * b[1] + w[2] * c[1] + w[3] * d[1]
                const n = xy.length
                table.push(
                    table[table.length - 1] +
                        Math.hypot(x - xy[n - 2], y - xy[n - 1])
                )
                xy.push(x, y)
                const count = turn.length
                tangent(i === resolution ? t - 1e-6 : t)
                if (turn.length === count) turn.push(turn[count - 1] ?? 0)
            }
        }
    }

    /**
     * The point on the table at `distance`, by bisection. Past the ends,
     * along the end tangents.
     */
    function at(distance: number): Pose {
        measure()
        const last = table.length - 1
        let i = 1
        if (distance >= table[last]) i = last
        else if (distance > 0) {
            let lo = 1,
                hi = last
            while (lo < hi) {
                const mid = (lo + hi) >> 1
                if (table[mid] < distance) lo = mid + 1
                else hi = mid
            }
            i = lo
        }
        const span = table[i] - table[i - 1] || 1
        const t = (distance - table[i - 1]) / span
        const x0 = xy[2 * i - 2],
            y0 = xy[2 * i - 1]
        const dx = xy[2 * i] - x0,
            dy = xy[2 * i + 1] - y0
        const along = Math.min(1, Math.max(0, t))
        return {
            x: x0 + dx * t,
            y: y0 + dy * t,
            rotateZ: turn[i - 1] + (turn[i] - turn[i - 1]) * along,
        }
    }

    return {
        get length() {
            measure()
            return table[table.length - 1]
        },
        at,
    }
}
