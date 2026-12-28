/**
 * Where an item sits, relative to its CSS slot. Transforms compose as
 * CSS `translate3d(x, y, z) rotateY() rotateX() rotateZ() scale()`, so
 * an item turns about its own centre (the default `transform-origin`).
 *
 * @public
 */
export interface Pose {
    x?: number
    y?: number
    z?: number
    rotateX?: number
    rotateY?: number
    rotateZ?: number
    scale?: number
    opacity?: number
}

export type Vec3 = [number, number, number]

export interface Point2 {
    x: number
    y: number
}

/**
 * The parent's camera, from its CSS `perspective` and
 * `perspective-origin`, in the parent's own pixels.
 */
export interface Camera {
    d: number
    x: number
    y: number
}

const rad = Math.PI / 180

/**
 * Rotate a point as CSS `rotateY(ry) rotateX(rx) rotateZ(rz)` does.
 * Pure, so solvers and other runtimes can call it.
 */
export function rotatePoint([x, y, z]: Vec3, rx = 0, ry = 0, rz = 0): Vec3 {
    let c: number, s: number, t: number
    if (rz) {
        c = Math.cos(rz * rad)
        s = Math.sin(rz * rad)
        t = x * c - y * s
        y = x * s + y * c
        x = t
    }
    if (rx) {
        c = Math.cos(rx * rad)
        s = Math.sin(rx * rad)
        t = y * c - z * s
        z = y * s + z * c
        y = t
    }
    if (ry) {
        c = Math.cos(ry * rad)
        s = Math.sin(ry * rad)
        t = x * c + z * s
        z = z * c - x * s
        x = t
    }
    return [x, y, z]
}

/**
 * A point on an item's face, `[u, v]` pixels from its centre, in the
 * parent's 3D space. `origin` is the centre of the item's CSS slot.
 */
export function placePoint(
    pose: Pose,
    origin: Point2,
    u: number,
    v: number
): Vec3 {
    const s = pose.scale ?? 1
    const [x, y, z] = rotatePoint(
        [u * s, v * s, 0],
        pose.rotateX,
        pose.rotateY,
        pose.rotateZ
    )
    return [
        origin.x + (pose.x || 0) + x,
        origin.y + (pose.y || 0) + y,
        (pose.z || 0) + z,
    ]
}

/**
 * Project a point in the parent's 3D space onto its plane, through its
 * camera, or flat without one.
 */
export function project([x, y, z]: Vec3, camera?: Camera): Point2 | null {
    if (!camera) return { x, y }
    const w = camera.d - z
    if (w <= 0.001) return null
    const k = camera.d / w
    return {
        x: camera.x + (x - camera.x) * k,
        y: camera.y + (y - camera.y) * k,
    }
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
]

/**
 * The inverse of `placePoint` then `project`: the `[u, v]` on an item's
 * face (its plane extends past its edges) under a point of the parent's
 * plane. For gaps between items, this extends the nearest item's face.
 */
export function unprojectPoint(
    pose: Pose,
    origin: Point2,
    point: Point2,
    camera?: Camera
): [number, number] | null {
    const o = placePoint(pose, origin, 0, 0)
    const a = sub(placePoint(pose, origin, 1, 0), o)
    const b = sub(placePoint(pose, origin, 0, 1), o)
    const eye: Vec3 = camera
        ? [camera.x, camera.y, camera.d]
        : [point.x, point.y, 1]
    const dir = sub([point.x, point.y, 0], eye)
    const n = cross(b, dir)
    const det = dot(a, n)
    if (Math.abs(det) < 1e-9) return null
    const w = sub(eye, o)
    // eye + t * dir = o + u * a + v * b
    return [dot(w, n) / det, dot(a, cross(w, dir)) / det]
}
