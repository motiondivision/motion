import type { Point2 } from "./math"

export type Bounds = ([number, number] | undefined)[]

/**
 * Where a candidate value puts the point being dragged, or nothing if
 * it isn't visible there. It must be pure: the solver calls it many
 * times with values it never commits.
 */
export type Sample = (values: number[]) => Point2 | null | undefined

const clampTo = (v: number[], bounds?: Bounds) =>
    bounds
        ? v.map((n, i) =>
              bounds[i]
                  ? Math.min(bounds[i]![1], Math.max(bounds[i]![0], n))
                  : n
          )
        : v

/**
 * Find the values, starting from `seed`, that put `sample` nearest
 * `target`. A damped Gauss-Newton search, for one or two values: a
 * linear arrangement is solved in one step, a curve or helix in a few.
 * Starting from the last solution keeps it on the same branch where a
 * path crosses itself.
 *
 * Pure: it calls nothing but `sample`, so it runs in Node or a worker,
 * and never writes to a value.
 */
export function solve(
    sample: Sample,
    target: Point2,
    seed: number[],
    bounds?: Bounds,
    iterations = 8
): number[] {
    const cost = (p: Point2 | null | undefined) =>
        p ? (p.x - target.x) ** 2 + (p.y - target.y) ** 2 : Infinity

    let v = seed
    let p = sample(v)
    let best = cost(p)

    for (let i = 0; i < iterations && best > 1e-4 && p; i++) {
        const dx = target.x - p.x
        const dy = target.y - p.y

        /**
         * Central differences, in the units of each value.
         */
        const jacobian = v.map((_, j) => {
            const h = 1e-4 * Math.max(1, Math.abs(v[j]))
            const a = v.slice()
            const b = v.slice()
            a[j] += h
            b[j] -= h
            const r = sample(a) || p!
            const l = sample(b) || p!
            return [(r.x - l.x) / (2 * h), (r.y - l.y) / (2 * h)]
        })

        /**
         * Normal equations, with a little damping so a value that
         * doesn't move the point (a turned card seen edge on) stays put.
         */
        const [ax, ay] = jacobian[0]
        const [bx, by] = jacobian[1] || [0, 0]
        const aa = ax * ax + ay * ay + 1e-6
        const bb = bx * bx + by * by + 1e-6
        const ab = ax * bx + ay * by
        const det = aa * bb - ab * ab
        const u = ax * dx + ay * dy
        const w = bx * dx + by * dy
        const step = [(u * bb - w * ab) / det, (w * aa - u * ab) / det]

        let accepted = false
        for (let scale = 1; scale > 0.004; scale /= 2) {
            const next = clampTo(
                v.map((n, j) => n + step[j] * scale),
                bounds
            )
            const q = sample(next)
            const error = cost(q)
            if (error < best) {
                v = next
                p = q
                best = error
                accepted = true
                break
            }
        }
        if (!accepted) break
    }

    return v
}
