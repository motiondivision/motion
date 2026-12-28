import type { Point2 } from "../pose/math"

/**
 * A 3x3 projective map, row-major, acting on `[x, y, 1]`. Every 2D and
 * 3D CSS transform maps a flat element onto the screen as one of these.
 */
export type Homography = number[]

/**
 * The map from the square `[0, s]²` to four points (top left, top
 * right, bottom right, bottom left), or nothing if they're degenerate.
 */
export function squareTo(
    [a, b, c, d]: Point2[],
    s = 1
): Homography | undefined {
    const dx1 = b.x - c.x,
        dx2 = d.x - c.x,
        dx3 = a.x - b.x + c.x - d.x
    const dy1 = b.y - c.y,
        dy2 = d.y - c.y,
        dy3 = a.y - b.y + c.y - d.y
    const k = dx1 * dy2 - dx2 * dy1
    if (Math.abs(k) < 1e-9) return
    const g = (dx3 * dy2 - dx2 * dy3) / k
    const h = (dx1 * dy3 - dx3 * dy1) / k
    return [
        (b.x - a.x + g * b.x) / s,
        (d.x - a.x + h * d.x) / s,
        a.x,
        (b.y - a.y + g * b.y) / s,
        (d.y - a.y + h * d.y) / s,
        a.y,
        g / s,
        h / s,
        1,
    ]
}

export function apply(m: Homography, x: number, y: number): Point2 | null {
    const w = m[6] * x + m[7] * y + m[8]
    if (Math.abs(w) < 1e-9) return null
    return {
        x: (m[0] * x + m[1] * y + m[2]) / w,
        y: (m[3] * x + m[4] * y + m[5]) / w,
    }
}

export function invert3(m: Homography): Homography | undefined {
    const [a, b, c, d, e, f, g, h, i] = m
    const A = e * i - f * h,
        B = f * g - d * i,
        C = d * h - e * g
    const det = a * A + b * B + c * C
    if (Math.abs(det) < 1e-12) return
    return [
        A / det,
        (c * h - b * i) / det,
        (b * f - c * e) / det,
        B / det,
        (a * i - c * g) / det,
        (c * d - a * f) / det,
        C / det,
        (b * g - a * h) / det,
        (a * e - b * d) / det,
    ]
}
