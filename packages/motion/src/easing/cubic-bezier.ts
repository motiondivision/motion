import { noop } from "../utils/noop"
import type { EasingFunction } from "../animation/types"

/**
 * One axis of a cubic bezier through (0, 0) and (1, 1) at parameter t.
 */
const calcBezier = (t: number, a1: number, a2: number) =>
    (((1 - 3 * a2 + 3 * a1) * t + (3 * a2 - 6 * a1)) * t + 3 * a1) * t

/**
 * CSS cubic-bezier(). Solves x(t) = x by bisection down to adjacent floating
 * point numbers: exact, monotonic for monotonic curves, and small.
 */
export const cubicBezier = (
    x1: number,
    y1: number,
    x2: number,
    y2: number
): EasingFunction =>
    x1 === y1 && x2 === y2
        ? noop
        : (x) => {
              if (x <= 0) return 0
              if (x >= 1) return 1
              let lower = 0
              let upper = 1
              let t = x
              let current
              while (
                  (t = (lower + upper) / 2) !== lower &&
                  t !== upper &&
                  (current = calcBezier(t, x1, x2)) !== x
              ) {
                  current < x ? (lower = t) : (upper = t)
              }
              return calcBezier(t, y1, y2)
          }
