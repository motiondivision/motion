import { GroupAnimationWithThen } from "../animation/GroupAnimationWithThen"
import { animateSingleValue } from "../animation/animate/single-value"
import type { ValueAnimationTransition } from "../animation/types"
import { cancelFrame, frame } from "../frameloop"
import { buildTransform } from "../render/html/utils/build-transform"
import { visualElementStore } from "../render/store"
import { motionValue } from "../value"
import { liveLayouts } from "./live"
import { prefersReducedMotion } from "./release"
import type { Pose } from "./math"

/**
 * Where elements are in 3D, from the poses around them and their layout,
 * for `animateLayout()`. Nothing here reads a transform back from the
 * DOM: a 3D parent is a posed element, and an element's own place in it
 * comes from `offsetLeft`, `offsetTop` and its size, which transforms
 * don't change.
 *
 * Matrices are 4x4, row-major, and act on column vectors.
 */
export type Mat = number[]

const identity = (): Mat => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export function mul(a: Mat, b: Mat): Mat {
    const out: Mat = []
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
            let sum = 0
            for (let k = 0; k < 4; k++) sum += a[r * 4 + k] * b[k * 4 + c]
            out[r * 4 + c] = sum
        }
    }
    return out
}

const chain = (...ms: Mat[]) => ms.reduce(mul)

export function invert(m: Mat): Mat | undefined {
    const a = m.slice()
    const out = identity()
    for (let c = 0; c < 4; c++) {
        let pivot = c
        for (let r = c + 1; r < 4; r++) {
            if (Math.abs(a[r * 4 + c]) > Math.abs(a[pivot * 4 + c])) pivot = r
        }
        if (Math.abs(a[pivot * 4 + c]) < 1e-12) return
        for (let k = 0; k < 4; k++) {
            ;[a[c * 4 + k], a[pivot * 4 + k]] = [a[pivot * 4 + k], a[c * 4 + k]]
            ;[out[c * 4 + k], out[pivot * 4 + k]] = [
                out[pivot * 4 + k],
                out[c * 4 + k],
            ]
        }
        const d = a[c * 4 + c]
        for (let k = 0; k < 4; k++) {
            a[c * 4 + k] /= d
            out[c * 4 + k] /= d
        }
        for (let r = 0; r < 4; r++) {
            if (r === c) continue
            const f = a[r * 4 + c]
            if (!f) continue
            for (let k = 0; k < 4; k++) {
                a[r * 4 + k] -= f * a[c * 4 + k]
                out[r * 4 + k] -= f * out[c * 4 + k]
            }
        }
    }
    return out
}

const translate = (x = 0, y = 0, z = 0): Mat => [
    1,
    0,
    0,
    x,
    0,
    1,
    0,
    y,
    0,
    0,
    1,
    z,
    0,
    0,
    0,
    1,
]
const scale = (x: number, y = x, z = 1): Mat => [
    x,
    0,
    0,
    0,
    0,
    y,
    0,
    0,
    0,
    0,
    z,
    0,
    0,
    0,
    0,
    1,
]
const radians = (deg = 0) => (deg * Math.PI) / 180
function rotateX(deg?: number): Mat {
    const c = Math.cos(radians(deg))
    const s = Math.sin(radians(deg))
    return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]
}
function rotateY(deg?: number): Mat {
    const c = Math.cos(radians(deg))
    const s = Math.sin(radians(deg))
    return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]
}
function rotateZ(deg?: number): Mat {
    const c = Math.cos(radians(deg))
    const s = Math.sin(radians(deg))
    return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}

/**
 * A perspective of `d` px seen from `(x, y)`, as CSS applies a parent's
 * `perspective` and `perspective-origin` to its children.
 */
const perspective = (d: number, x: number, y: number): Mat =>
    chain(
        translate(x, y),
        [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / d, 1],
        translate(-x, -y)
    )

/**
 * A pose as `pose()` writes it, about the centre of a `w` by `h` box.
 */
export const poseMatrix = (p: Pose, w: number, h: number): Mat =>
    chain(
        translate(w / 2 + (p.x || 0), h / 2 + (p.y || 0), p.z || 0),
        rotateY(p.rotateY),
        rotateX(p.rotateX),
        rotateZ(p.rotateZ),
        scale(p.scale ?? 1),
        translate(-w / 2, -h / 2)
    )

/**
 * The live pose shown on an element of one of `pose()`'s layouts. CSS
 * places it when there's no arrangement: no pose.
 */
export function poseOn(el: Element): Pose | undefined {
    for (const layout of liveLayouts) {
        const i = layout.elements.indexOf(el as HTMLElement)
        if (i >= 0) return (layout.arrangement && layout.shown(i)) || {}
    }
}

interface Lens {
    d: number
    x: number
    y: number
}

function lensOf(el: Element): Lens | undefined {
    const style = getComputedStyle(el)
    const d = parseFloat(style.perspective)
    if (!d) return
    const [x, y] = (style.perspectiveOrigin || "").split(" ").map(parseFloat)
    return {
        d,
        x: isNaN(x) ? (el as HTMLElement).offsetWidth / 2 : x,
        y: isNaN(y) ? (el as HTMLElement).offsetHeight / 2 : y,
    }
}

/**
 * Whether an element sits in a 3D space that poses describe: it, or a
 * parent, is posed or has a perspective.
 */
export function inSpace(el: Element | null): boolean {
    for (let e = el; e; e = e.parentElement) {
        if (poseOn(e) || (e !== el && lensOf(e))) return true
    }
    return false
}

/**
 * A frame from an element's own pixels to the viewport, split at its
 * one perspective (the nearest) so transitions can keep it: `pre` then
 * the lens then `post`. Without a perspective, it's all `post`.
 */
export interface Frame {
    pre: Mat
    lens?: Lens
    post: Mat
}

export const frameMatrix = ({ pre, lens, post }: Frame) =>
    lens ? chain(pre, perspective(lens.d, lens.x, lens.y), post) : post

/**
 * The frame of `el`, from its layout and the poses above it. `ownPose`
 * includes the element's own pose, when it has one.
 */
export function frameOf(el: HTMLElement, ownPose = true): Frame {
    /**
     * Outside any posed space, where the page shows it: this keeps CSS
     * `translate` and `scale`, which apply on top of the transforms
     * written here.
     */
    if (!inSpace(el)) {
        const r = el.getBoundingClientRect()
        return {
            pre: identity(),
            post: mul(
                translate(r.left, r.top),
                scale(
                    r.width / (el.offsetWidth || 1) || 1,
                    r.height / (el.offsetHeight || 1) || 1
                )
            ),
        }
    }
    const parent = el.offsetParent as HTMLElement | null
    const own = ownPose && poseOn(el)
    const local = chain(
        translate(
            el.offsetLeft + (parent?.clientLeft || 0),
            el.offsetTop + (parent?.clientTop || 0)
        ),
        own ? poseMatrix(own, el.offsetWidth, el.offsetHeight) : identity()
    )

    if (!parent || (!inSpace(parent) && !lensOf(parent))) {
        /**
         * A flat parent: placed where the page shows it.
         */
        const box =
            parent && parent !== document.body && parent.getBoundingClientRect()
        const base = box
            ? translate(box.left, box.top)
            : translate(-scrollX, -scrollY)
        const lens = parent && lensOf(parent)
        return lens
            ? { pre: base, lens, post: local }
            : { pre: identity(), post: mul(base, local) }
    }

    /**
     * Inside a posed space. Flattening by a parent without preserve-3d
     * is left out: it only differs for items raised off their parent's
     * plane inside another 3D turn, and it would make frames singular.
     */
    const above = frameOf(parent)
    const lens = lensOf(parent)
    if (lens && !above.lens) {
        return { pre: frameMatrix(above), lens, post: local }
    }
    const inner = lens ? mul(perspective(lens.d, lens.x, lens.y), local) : local
    return above.lens
        ? { pre: above.pre, lens: above.lens, post: mul(above.post, inner) }
        : { pre: identity(), post: mul(above.post, inner) }
}

/**
 * An affine matrix as translation, rotation (a quaternion) and the
 * upper triangle of its scale and skew, so two can be mixed rigidly.
 */
interface Parts {
    t: number[]
    q: number[]
    u: number[]
}

function decompose(m: Mat): Parts {
    const col = (c: number) => [m[c], m[4 + c], m[8 + c]]
    const dot = (a: number[], b: number[]) =>
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    const len = (a: number[]) => Math.sqrt(dot(a, a)) || 1e-12
    const [a0, a1, a2] = [col(0), col(1), col(2)]
    const u00 = len(a0)
    const q0 = a0.map((n) => n / u00)
    const u01 = dot(q0, a1)
    const b1 = a1.map((n, i) => n - u01 * q0[i])
    const u11 = len(b1)
    const q1 = b1.map((n) => n / u11)
    const u02 = dot(q0, a2)
    const u12 = dot(q1, a2)
    const b2 = a2.map((n, i) => n - u02 * q0[i] - u12 * q1[i])
    let u22 = len(b2)
    let q2 = b2.map((n) => n / u22)
    /**
     * A flattened matrix has no z column: keep the rotation proper.
     */
    const cross = [
        q0[1] * q1[2] - q0[2] * q1[1],
        q0[2] * q1[0] - q0[0] * q1[2],
        q0[0] * q1[1] - q0[1] * q1[0],
    ]
    if (dot(cross, q2) < 0 || u22 < 1e-9) {
        if (u22 < 1e-9) u22 = 0
        else u22 = -u22
        q2 = cross
    }
    // Rotation matrix [q0 q1 q2] (as columns) to a quaternion.
    const [r00, r10, r20] = q0
    const [r01, r11, r21] = q1
    const [r02, r12, r22] = q2
    const trace = r00 + r11 + r22
    let q: number[]
    if (trace > 0) {
        const s = Math.sqrt(trace + 1) * 2
        q = [s / 4, (r21 - r12) / s, (r02 - r20) / s, (r10 - r01) / s]
    } else if (r00 > r11 && r00 > r22) {
        const s = Math.sqrt(1 + r00 - r11 - r22) * 2
        q = [(r21 - r12) / s, s / 4, (r01 + r10) / s, (r02 + r20) / s]
    } else if (r11 > r22) {
        const s = Math.sqrt(1 + r11 - r00 - r22) * 2
        q = [(r02 - r20) / s, (r01 + r10) / s, s / 4, (r12 + r21) / s]
    } else {
        const s = Math.sqrt(1 + r22 - r00 - r11) * 2
        q = [(r10 - r01) / s, (r02 + r20) / s, (r12 + r21) / s, s / 4]
    }
    return {
        t: [m[3], m[7], m[11]],
        q,
        u: [u00, u01, u02, u11, u12, u22],
    }
}

function compose({ t, q, u }: Parts): Mat {
    const [w, x, y, z] = q
    const r = [
        1 - 2 * (y * y + z * z),
        2 * (x * y - z * w),
        2 * (x * z + y * w),
        2 * (x * y + z * w),
        1 - 2 * (x * x + z * z),
        2 * (y * z - x * w),
        2 * (x * z - y * w),
        2 * (y * z + x * w),
        1 - 2 * (x * x + y * y),
    ]
    const [u00, u01, u02, u11, u12, u22] = u
    const up = [u00, u01, u02, 0, u11, u12, 0, 0, u22]
    const m = identity()
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            let sum = 0
            for (let k = 0; k < 3; k++) sum += r[i * 3 + k] * up[k * 3 + j]
            m[i * 4 + j] = sum
        }
        m[i * 4 + 3] = t[i]
    }
    return m
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function slerp(a: number[], b: number[], t: number) {
    let d = a.reduce((s, n, i) => s + n * b[i], 0)
    if (d < 0) {
        b = b.map((n) => -n)
        d = -d
    }
    if (d > 0.9995) {
        const q = a.map((n, i) => lerp(n, b[i], t))
        const l = Math.hypot(...q)
        return q.map((n) => n / l)
    }
    const angle = Math.acos(d)
    const s = Math.sin(angle)
    const ka = Math.sin((1 - t) * angle) / s
    const kb = Math.sin(t * angle) / s
    return a.map((n, i) => n * ka + b[i] * kb)
}

/**
 * Mix two affine matrices rigidly about a pivot (an element's centre):
 * its position, size and turn each move evenly, as a layout animation
 * does.
 */
export function mixAffine(a: Mat, b: Mat, x = 0, y = 0) {
    const pivot = translate(x, y)
    const back = translate(-x, -y)
    const pa = decompose(mul(a, pivot))
    const pb = decompose(mul(b, pivot))
    return (t: number) =>
        mul(
            compose({
                t: pa.t.map((n, i) => lerp(n, pb.t[i], t)),
                q: slerp(pa.q, pb.q, t),
                u: pa.u.map((n, i) => lerp(n, pb.u[i], t)),
            }),
            back
        )
}

/**
 * Mix two frames, keeping their perspective: each side of it mixes
 * rigidly, and the lens moves between them. A frame without one has a
 * lens infinitely far away.
 */
export function mixFrames(a: Frame, b: Frame, x = 0, y = 0) {
    const lensA = a.lens || (b.lens && { ...b.lens, d: Infinity })
    const lensB = b.lens || (a.lens && { ...a.lens, d: Infinity })
    /**
     * Without a perspective on either side, all of it mixes as one.
     */
    if (!lensA || !lensB) {
        return mixAffine(frameMatrix(a), frameMatrix(b), x, y)
    }
    const pre = mixAffine(
        a.lens ? a.pre : identity(),
        b.lens ? b.pre : identity()
    )
    const post = mixAffine(
        a.lens ? a.post : frameMatrix(a),
        b.lens ? b.post : frameMatrix(b),
        x,
        y
    )
    return (t: number) => {
        const k = lerp(1 / lensA.d, 1 / lensB.d, t)
        const x = lerp(lensA.x, lensB.x, t)
        const y = lerp(lensA.y, lensB.y, t)
        return chain(
            pre(t),
            translate(x, y),
            [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -k, 1],
            translate(-x, -y),
            post(t)
        )
    }
}

/**
 * The part of `world` that places an element's own plane (z = 0) on
 * screen, as seen from inside `frame`: a 2D homography, embedded so CSS
 * gives the same picture whether the parent flattens or keeps 3D.
 */
function within(frame: Mat, world: Mat): Mat | undefined {
    const plane = (m: Mat) => [0, 1, 3, 4, 5, 7, 12, 13, 15].map((i) => m[i])
    const [a, b, c, d, e, f, g, h, k] = plane(frame)
    const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g)
    if (Math.abs(det) < 1e-12) return
    const inv = [
        e * k - f * h,
        c * h - b * k,
        b * f - c * e,
        f * g - d * k,
        a * k - c * g,
        c * d - a * f,
        d * h - e * g,
        b * g - a * h,
        a * e - b * d,
    ].map((n) => n / det)
    const w = plane(world)
    const r: number[] = []
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            r[i * 3 + j] =
                inv[i * 3] * w[j] +
                inv[i * 3 + 1] * w[3 + j] +
                inv[i * 3 + 2] * w[6 + j]
        }
    }
    return [
        r[0],
        r[1],
        0,
        r[2],
        r[3],
        r[4],
        0,
        r[5],
        0,
        0,
        1,
        0,
        r[6],
        r[7],
        0,
        r[8],
    ]
}

const css = (m: Mat) =>
    `matrix3d(${[0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15]
        .map((i) => +m[i].toFixed(6))
        .join(",")})`

/**
 * What an element showed before a layout change: its frame and size.
 */
export interface Snapshot {
    frame: Frame
    width: number
    height: number
    radius: string
}

/**
 * The one animation writing each element's transform, so a newer one can
 * take over from where it's drawn, and only the last restores styles.
 */
interface Writer {
    base: Mat
    local: Mat
    styles: string[]
    stop(): void
}
const writers = new WeakMap<HTMLElement, Writer>()
const styleKeys = [
    "transform",
    "transformOrigin",
    "borderRadius",
    "opacity",
] as const

/**
 * Where an element is drawn now: its layout's frame, or the frame
 * an animation still writing it shows.
 */
export function snapshot(el: HTMLElement): Snapshot {
    const writer = writers.get(el)
    return {
        frame: writer
            ? { pre: identity(), post: mul(writer.base, writer.local) }
            : frameOf(el),
        width: el.offsetWidth,
        height: el.offsetHeight,
        radius: getComputedStyle(el).borderTopLeftRadius,
    }
}

/**
 * Take over writing `el`: stop the animation writing it now, and keep
 * the styles from before any animation wrote it.
 */
function claim(el: HTMLElement, base: Mat, stop: () => void): Writer {
    const previous = writers.get(el)
    const writer: Writer = {
        base,
        local: identity(),
        styles: previous
            ? previous.styles
            : styleKeys.map((key) => el.style[key]),
        stop,
    }
    writers.set(el, writer)
    previous?.stop()
    return writer
}

/**
 * Let go of `el`, restoring its styles, unless a newer animation owns it.
 */
function release(el: HTMLElement, writer: Writer) {
    if (writers.get(el) !== writer) return
    writers.delete(el)
    styleKeys.forEach((key, i) => (el.style[key] = writer.styles[i]))
    /**
     * Hand the element's own transform values back to Motion.
     */
    ;(visualElementStore.get(el) as any)?.scheduleRender?.()
}

/**
 * Run `render` after each frame Motion renders (so the element's own
 * transform values have their say first) while `progress` animates to 1.
 * However the animation ends (completes, stops or is cancelled), `end`
 * runs once.
 */
function drive(
    render: (t: number) => void,
    transition: ValueAnimationTransition,
    end: () => void,
    now = true
) {
    const progress = motionValue(0)
    const loop = () => render(progress.get())
    let ended = false
    const finish = () => {
        if (ended) return
        ended = true
        cancelFrame(loop)
        end()
    }
    const instant = prefersReducedMotion()
    const controls = animateSingleValue(progress, 1, {
        duration: 0.6,
        ease: [0.25, 0.1, 0.25, 1],
        ...transition,
        ...(instant ? { duration: 0, delay: 0 } : {}),
        onComplete: () => {
            finish()
            transition.onComplete?.()
        },
        onStop: finish,
        onCancel: finish,
    } as ValueAnimationTransition)
    if (!ended) {
        frame.postRender(loop, true)
        now && loop()
    }
    /**
     * Finished at once (reduced motion, no duration): nothing to control.
     */
    if (!controls) return new GroupAnimationWithThen([])
    for (const key of ["stop", "cancel"] as const) {
        const original = controls[key].bind(controls)
        controls[key] = () => {
            finish()
            original()
        }
    }
    return controls
}

const resized = (f: Frame, sx: number, sy: number): Frame => ({
    ...f,
    post: mul(f.post, scale(sx, sy)),
})

const ownTransform = (e: HTMLElement) => {
    const ve = visualElementStore.get(e) as any
    const t = ve ? buildTransform(ve.latestValues, {}) : "none"
    return t === "none" ? "" : t
}

/**
 * Write a local matrix (with `origin 0 0`) to an element, its own
 * transform values on top, and border radius kept round under scale.
 */
function place(e: HTMLElement, local: Mat, radius?: number) {
    const width = e.offsetWidth || 1
    const height = e.offsetHeight || 1
    const extra = ownTransform(e)
    e.style.transformOrigin = "0 0"
    e.style.transform =
        css(local) +
        (extra
            ? ` translate(${width / 2}px, ${height / 2}px) ${extra} translate(${
                  -width / 2
              }px, ${-height / 2}px)`
            : "")
    if (radius !== undefined) {
        const fx = Math.hypot(local[0], local[4], local[8]) || 1
        const fy = Math.hypot(local[1], local[5], local[9]) || 1
        e.style.borderRadius = `${radius / fx}px / ${radius / fy}px`
    }
}

/**
 * Frames of elements outside posed space don't move: measure them once,
 * before anything writes to them.
 */
const frameNow = (e: HTMLElement, own?: boolean) => {
    const f = frameMatrix(frameOf(e, own))
    return inSpace(e) ? () => frameMatrix(frameOf(e, own)) : () => f
}

/**
 * Move an element from what `from` showed to its own place, in the 3D
 * space poses describe, even while a posed parent moves. Its own transform
 * values (x, rotate...) apply on top. `follower` elements cover it
 * throughout, and `fade` crossfades it in over them.
 */
export function moveInSpace(
    el: HTMLElement,
    from: Snapshot,
    transition: ValueAnimationTransition,
    followers: HTMLElement[] = [],
    fade = false
) {
    const w = el.offsetWidth || 1
    const h = el.offsetHeight || 1
    const target = frameOf(el)
    const start = resized(from.frame, from.width / w, from.height / h)
    if (!invert(frameMatrix(target))) return

    /**
     * Mix where it's shown on screen, keeping any perspective, then
     * place it within its parent's frame as that is now: a posed
     * parent can move at the same time.
     */
    const mix = mixFrames(start, target, w / 2, h / 2)
    const elFrame = frameNow(el)
    const followerFrames = followers.map((f) => frameNow(f, false))
    const r0 = parseFloat(from.radius) || 0
    const r1 = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
    const rounded = r0 || r1

    let controls: ReturnType<typeof drive> | undefined
    const stop = () => controls?.stop()
    const owned = [el, ...followers].map((e, i) =>
        claim(e, i ? followerFrames[i - 1]() : elFrame(), stop)
    )

    controls = drive(
        (t) => {
            const r = rounded ? lerp(r0, r1, t) : undefined
            const m = within(elFrame(), mix(t)) || identity()
            owned[0].local = m
            place(el, m, r)
            if (fade) el.style.opacity = String(t)
            if (!followers.length) return
            const world = mix(t)
            followers.forEach((f, i) => {
                const local = within(
                    followerFrames[i](),
                    mul(
                        world,
                        scale(
                            w / (f.offsetWidth || 1),
                            h / (f.offsetHeight || 1)
                        )
                    )
                )
                if (local) {
                    owned[i + 1].local = local
                    place(f, local, r)
                }
                f.style.opacity = String(1 - t)
            })
        },
        transition,
        () => [el, ...followers].forEach((e, i) => release(e, owned[i]))
    )
    return controls
}

/**
 * Keep `follower` over `lead` while a posed lead moves, as an exiting
 * shared element does: it covers the lead, then fades out at the end.
 * A follower outside the lead's clipping (a fixed lightbox) keeps the
 * move visible where the lead is clipped.
 */
export function followInSpace(
    follower: HTMLElement,
    lead: HTMLElement,
    transition: ValueAnimationTransition
) {
    const fw = follower.offsetWidth || 1
    const fh = follower.offsetHeight || 1
    const base = frameMatrix(frameOf(follower, false))
    let controls: ReturnType<typeof drive> | undefined
    const owned = claim(follower, base, () => controls?.stop())
    controls = drive(
        (t) => {
            const world = mul(
                frameMatrix(frameOf(lead)),
                scale(lead.offsetWidth / fw, lead.offsetHeight / fh)
            )
            const local = within(base, world)
            if (!local) return
            owned.local = local
            place(follower, local)
            follower.style.opacity = String(1 - Math.max(0, (t - 0.75) / 0.25))
        },
        transition,
        () => release(follower, owned),
        false
    )
    return controls
}
