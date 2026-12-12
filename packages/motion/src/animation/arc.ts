import type { ArcPoint, PathFunction, PathPoint } from "./types"

export interface ArcOptions {
    /** Bend amount. 1 bends as far as half the distance. Default 0.5. */
    strength?: number
    /** Where along the movement the bend peaks, 0-1. Default 0.5. */
    peak?: number
    /** Side of the bulge relative to the direction of travel. */
    direction?: "cw" | "ccw"
    /** Rotate along the tangent: true, or a 0-1 factor. */
    rotate?: boolean | number
}

/**
 * Movements shorter than this (px) stay straight.
 */
const minDistance = 20

/**
 * Curve `x`/`y` movement along a quadratic bezier. Reuse one instance per
 * element so the automatic bulge side stays on the same side of the screen
 * when the movement reverses.
 */
export function arc({
    strength = 0.5,
    peak = 0.5,
    direction,
    rotate = false,
}: ArcOptions = {}): PathFunction {
    const rotation = +rotate
    /** Screen-space side of the last automatic bulge */
    let lastX = 0
    let lastY = 1

    return (from: PathPoint, to: PathPoint) => {
        const dx = to.x - from.x
        const dy = to.y - from.y
        const distance = Math.hypot(dx, dy)
        let bendX = 0
        let bendY = 0
        let alongX = dx / 2
        let alongY = dy / 2

        if (distance >= minDistance && strength) {
            /**
             * Unit normal, a quarter turn clockwise on screen from the
             * direction of travel.
             */
            let nx = -dy / distance
            let ny = dx / distance
            let side = direction === "cw" ? -1 : 1
            if (!direction) {
                const dot = nx * lastX + ny * lastY
                side = dot < 0 || (!dot && nx < 0) ? -1 : 1
                lastX = nx * side
                lastY = ny * side
            }
            nx *= side
            ny *= side
            /**
             * The control point's height is twice the curve's height at
             * its peak; its position along the chord sets where the peak
             * is.
             */
            const along = 2 * peak - 0.5
            alongX = dx * along
            alongY = dy * along
            bendX = nx * strength * distance
            bendY = ny * strength * distance
        }

        const controlX = alongX + bendX
        const controlY = alongY + bendY
        const chordAngle = Math.atan2(dy, dx)

        return (p: number, out: ArcPoint = { x: 0, y: 0, rotate: 0 }) => {
            const q = 1 - p
            const a = 2 * p * q
            const b = p * p
            out.x = from.x + a * controlX + b * dx
            out.y = from.y + a * controlY + b * dy
            /**
             * Tangent: B'(p) / 2 = q * C + p * (D - C).
             */
            let turn = rotation
                ? Math.atan2(
                      q * controlY + p * (dy - controlY),
                      q * controlX + p * (dx - controlX)
                  ) - chordAngle
                : 0
            if (turn > Math.PI) turn -= 2 * Math.PI
            if (turn < -Math.PI) turn += 2 * Math.PI
            out.rotate = ((turn * 180) / Math.PI) * rotation
            return out
        }
    }
}
