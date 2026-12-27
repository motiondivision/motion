import { inertia } from "../animation/generators/inertia"
import { cancelFrame, frame } from "../frameloop"
import { time } from "../frameloop/sync-time"
import type { MotionValue } from "../value"
import { motionValue } from "../value"
import { placePoint, project, type Point2, type Pose, type Vec3 } from "./math"
import type { Arrangement } from "./pose"
import type { Surface } from "./surface"

type Quaternion = [number, number, number, number]

/**
 * Rotate `v` by the unit quaternion `[w, x, y, z]`.
 */
function rotate([w, x, y, z]: number[], [vx, vy, vz]: Vec3): Vec3 {
    const tx = 2 * (y * vz - z * vy)
    const ty = 2 * (z * vx - x * vz)
    const tz = 2 * (x * vy - y * vx)
    return [
        vx + w * tx + y * tz - z * ty,
        vy + w * ty + z * tx - x * tz,
        vz + w * tz + x * ty - y * tx,
    ]
}

const multiply = (
    [aw, ax, ay, az]: number[],
    [bw, bx, by, bz]: number[]
): Quaternion => [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
]

const normalise = (v: number[]) => {
    const l = Math.hypot(...v) || 1
    return v.map((n) => n / l)
}

const axisAngle = ([x, y, z]: number[], angle: number): Quaternion => {
    const s = Math.sin(angle / 2)
    return [Math.cos(angle / 2), x * s, y * s, z * s]
}

/**
 * The rotation that turns unit vector `a` to unit vector `b`.
 */
function between(a: Vec3, b: Vec3): Quaternion {
    const w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    /**
     * Opposite vectors: any axis at right angles turns one onto the other.
     */
    if (w < 1e-6) {
        const axis: Vec3 =
            Math.abs(a[0]) < 0.9 ? [0, a[2], -a[1]] : [-a[2], 0, a[0]]
        return normalise([0, ...axis]) as Quaternion
    }
    return normalise([
        w,
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]) as Quaternion
}

export interface SphereOptions {
    count: number
    radius: number | MotionValue<number> | (() => number)

    /**
     * `"camera"` keeps every item facing the viewer. `"outward"` turns
     * each to face out from the centre, keeping its top edge level.
     * Defaults to `"camera"`.
     */
    face?: "camera" | "outward"

    /**
     * The orientation, as four motion values of a quaternion. Made for
     * you if left out. Keep it to restore a rotation later.
     */
    value?: MotionValue<number>[]

    /**
     * A value that names the card at the front, like a `paginate()`
     * value. Moving it (`next()`, `goTo()`, the wheel) turns that card
     * to the front. A turn by hand comes to rest with a card at the
     * front, and moves the value to it.
     */
    focus?: MotionValue<number>
}

/**
 * Items spread evenly over a sphere, which the pointer rotates freely
 * as a ball.
 *
 * ```javascript
 * const globe = sphere({ count: cards.length, radius: 250 })
 * animatePose(layout, globe)
 * ```
 *
 * A press anywhere over the artwork, including items that stand out
 * past the sphere, grabs it. The grabbed point then follows the
 * pointer on the sphere itself, and carries on over the rim. A release
 * spins it on.
 *
 * @public
 */
export function sphere({
    count,
    radius,
    face = "camera",
    value = [1, 0, 0, 0].map((n) => motionValue(n)),
    focus,
}: SphereOptions): Arrangement<number[]> & {
    value: MotionValue<number>[]
    focus?: MotionValue<number>
} {
    const r = () =>
        typeof radius === "number"
            ? radius
            : typeof radius === "function"
            ? radius()
            : radius.get()

    /**
     * A Fibonacci lattice, starting at the front.
     */
    const golden = Math.PI * (3 - Math.sqrt(5))
    const points: Vec3[] = Array.from({ length: count }, (_, i) => {
        const z = count > 1 ? 1 - (2 * i) / (count - 1) : 1
        const ring = Math.sqrt(1 - z * z)
        const a = golden * i
        return [ring * Math.cos(a), ring * Math.sin(a), z]
    })

    function at(index: number, q: number[]): Pose | undefined {
        const point = points[index]
        if (!point) return
        const [x, y, z] = rotate(normalise(q), point)
        const size = r()
        const pose: Pose = { x: x * size, y: y * size, z: z * size }
        if (face === "outward") {
            pose.rotateY = (Math.atan2(x, z) * 180) / Math.PI
            pose.rotateX = (Math.atan2(-y, Math.hypot(x, z)) * 180) / Math.PI
        }
        return pose
    }

    let spin: { stop(): void } | undefined
    const read = () => normalise(value.map((v) => v.get()))

    /**
     * Turn the shortest way until card `index` is at the front.
     */
    function turnTo(index: number) {
        const point = points[index]
        if (!point) return
        spin?.stop()
        const from = read()
        const to = normalise(
            multiply(between(rotate(from, point), [0, 0, 1]), from)
        )
        const dot = from.reduce((sum, n, i) => sum + n * to[i], 0)
        const sign = dot < 0 ? -1 : 1
        const angle = Math.acos(Math.min(1, Math.abs(dot)))
        const start = time.now()
        const tick = () => {
            const t = Math.min(1, (time.now() - start) / 600)
            const e = 1 - (1 - t) ** 3
            const a = Math.sin((1 - e) * angle)
            const b = Math.sin(e * angle)
            const q = angle
                ? from.map(
                      (n, i) => (n * a + sign * to[i] * b) / Math.sin(angle)
                  )
                : to
            value.forEach((v, i) => v.set(q[i]))
            if (t >= 1) spin!.stop()
        }
        spin = { stop: () => cancelFrame(tick) }
        frame.update(tick, true)
    }

    /**
     * The card nearest the front.
     */
    const front = () => {
        const q = read()
        let best = 0
        points.forEach((p, i) => {
            if (rotate(q, p)[2] > rotate(q, points[best])[2]) best = i
        })
        return best
    }

    let quiet = false
    function settle() {
        const index = front()
        turnTo(index)
        if (!focus) return
        quiet = true
        ;(focus as any).jump?.(index) ?? focus.set(index)
        quiet = false
    }

    if (focus) {
        let last = Math.round(focus.get())
        const follow = (v: number) => {
            const index = Math.round(v)
            if (quiet || index === last) return
            last = index
            turnTo(index)
        }
        if ("target" in focus) (focus as any).on("target", follow)
        else focus.on("change", follow)
    }

    const surface: Surface = {
        grab(layout, point, { index }) {
            spin?.stop()
            const centre = layout.slot(0)
            const camera = layout.camera()
            const size = r()
            if (!size) return

            /**
             * A press outside the projected artwork isn't on the sphere.
             */
            if (index < 0) {
                const values = layout.read()
                let reach = size
                layout.elements.forEach((el, i) => {
                    const p = layout.shown(i, values)
                    if (!p) return
                    for (const [u, v] of [
                        [-1, -1],
                        [1, -1],
                        [1, 1],
                        [-1, 1],
                    ]) {
                        const c = project(
                            placePoint(
                                p,
                                layout.slot(i),
                                (u * el.offsetWidth) / 2,
                                (v * el.offsetHeight) / 2
                            ),
                            camera
                        )
                        if (c) {
                            reach = Math.max(
                                reach,
                                Math.hypot(c.x - centre.x, c.y - centre.y)
                            )
                        }
                    }
                })
                if (
                    Math.hypot(point.x - centre.x, point.y - centre.y) >
                    reach + 1
                ) {
                    return
                }
            }

            /**
             * Where a pointer meets the sphere, as a unit vector from its
             * centre. Past the rim, it carries on over the back, a radian
             * per radius.
             */
            function contact(p: Point2): Vec3 {
                const eye: Vec3 = camera
                    ? [camera.x - centre.x, camera.y - centre.y, camera.d]
                    : [p.x - centre.x, p.y - centre.y, 1e6]
                const dir = normalise([
                    p.x - centre.x - eye[0],
                    p.y - centre.y - eye[1],
                    -eye[2],
                ])
                const b = eye[0] * dir[0] + eye[1] * dir[1] + eye[2] * dir[2]
                const c = eye[0] ** 2 + eye[1] ** 2 + eye[2] ** 2 - size * size
                const disc = b * b - c
                if (disc >= 0) {
                    const t = -b - Math.sqrt(disc)
                    return normalise(eye.map((e, i) => e + dir[i] * t)) as Vec3
                }
                const nearest = eye.map((e, i) => e - dir[i] * b)
                const rim = normalise([nearest[0], nearest[1], 0])
                const beyond = (Math.hypot(...nearest) - size) / size
                return [
                    rim[0] * Math.cos(beyond),
                    rim[1] * Math.cos(beyond),
                    -Math.sin(beyond),
                ]
            }

            const from = contact(point)
            const start = layout.read()
            return {
                move: (p) =>
                    normalise(multiply(between(from, contact(p)), start)),
            }
        },

        /**
         * Spin on around the axis the sphere was turning about, with
         * inertia, from the velocity of its quaternion.
         */
        release(layout, velocity) {
            spin?.stop()
            const values = layout.values
            const q = layout.read()
            const conjugate = [q[0], -q[1], -q[2], -q[3]]
            const [, x, y, z] = multiply(
                velocity.length ? velocity : [0, 0, 0, 0],
                conjugate
            )
            const omega = [2 * x, 2 * y, 2 * z]
            const speed = Math.hypot(...omega)
            if (!(speed > 0.05)) {
                settle()
                return true
            }
            const axis = omega.map((n) => n / speed)

            /**
             * Inertia in radians, on the frame loop. Its starting speed
             * is power / timeConstant times the throw's, so these two
             * keep the drag's speed. The rest thresholds suit radians:
             * the defaults suit pixels, and would cut a slow spin dead.
             */
            const generator = inertia({
                keyframes: [0],
                velocity: speed,
                power: 0.5,
                timeConstant: 500,
                restDelta: 0.0005,
                restSpeed: 0.005,
            })
            const start = time.now()
            const tick = () => {
                const { value: a, done } = generator.next(time.now() - start)
                const next = multiply(axisAngle(axis, a), q)
                values.forEach((v, i) => v.set(next[i]))
                if (done) {
                    spin!.stop()
                    settle()
                }
            }
            spin = { stop: () => cancelFrame(tick) }
            frame.update(tick, true)
            return true
        },
    }

    return { value, at, surface, focus }
}
