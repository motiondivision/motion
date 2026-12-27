import type { ValueAnimationTransition } from "../animation/types"
import type { Pose } from "./math"
import type { PoseLayout } from "./pose"
import {
    frameMatrix,
    frameOf,
    inSpace,
    invert,
    followInSpace,
    moveInSpace,
    mul,
    poseOn,
    snapshot,
    type Mat,
    type Snapshot,
} from "./space"

const layoutSelector = "[data-layout],[data-layout-id]"

const visible = (el: Element) =>
    el.isConnected &&
    ((el as any).checkVisibility
        ? (el as any).checkVisibility({ visibilityProperty: true })
        : getComputedStyle(el).display !== "none" &&
          getComputedStyle(el).visibility !== "hidden")

const same = (a: Snapshot, b: Snapshot) => {
    const ma = frameMatrix(a.frame)
    const mb = frameMatrix(b.frame)
    return (
        a.width === b.width &&
        a.height === b.height &&
        ma.every((n, i) => Math.abs(n - mb[i]) < 1e-6)
    )
}

/**
 * Layout elements that sit in a 3D space poses describe, for
 * `animateLayout()`. Before the update, note what each one shows, and
 * what every element with a shared `data-layout-id` shows. After it,
 * move each from there to its new place, in that space, rather than
 * through projection (which can only describe flat boxes). `skip` lists
 * the elements projection leaves alone.
 */
export function captureSpace(scope: Element | Document, layouts: PoseLayout[]) {
    const skip = new Set<Element>()
    const posed = new Set<Element>()
    layouts.forEach((l) => l.elements.forEach((e) => posed.add(e)))

    const before = new Map<HTMLElement, Snapshot>()
    const ids = new Map<string, HTMLElement[]>()
    const shown = new Set<Element>()

    scope.querySelectorAll(layoutSelector).forEach((node) => {
        const el = node as HTMLElement
        const id = el.getAttribute("data-layout-id")
        const spatial = inSpace(el)
        if (!id && (!spatial || posed.has(el))) return
        if (visible(el)) shown.add(el)
        before.set(el, snapshot(el))
        if (id) ids.set(id, [...(ids.get(id) || []), el])
        if (spatial) skip.add(el)
    })

    /**
     * Once the DOM has changed, and the poses have their transitions:
     * start the moves. Returns their animations, and where posed items
     * coming back from a shared element start.
     */
    function start(
        transitionFor: (
            el: HTMLElement
        ) => ValueAnimationTransition = () => ({})
    ) {
        const animations: any[] = []
        const returning = new Map<PoseLayout, Map<number, Pose>>()
        const add = (a: unknown) => a && animations.push(a)

        before.forEach((snap, el) => {
            if (el.getAttribute("data-layout-id") || posed.has(el)) return
            if (!visible(el) || !inSpace(el)) return
            const now = snapshot(el)
            if (!same(snap, now)) add(moveInSpace(el, snap, transitionFor(el)))
        })

        /**
         * Each id's lead: the last element newly shown, or else the last
         * shown.
         */
        const leads = new Map<string, HTMLElement>()
        scope.querySelectorAll("[data-layout-id]").forEach((node) => {
            const el = node as HTMLElement
            const id = el.getAttribute("data-layout-id")!
            const current = leads.get(id)
            if (
                visible(el) &&
                (!current || shown.has(current) || !shown.has(el))
            ) {
                leads.set(id, el)
            }
        })

        leads.forEach((lead, id) => {
            const earlier = (ids.get(id) || []).filter(
                (e) => e !== lead && shown.has(e)
            )
            const source = earlier[earlier.length - 1]
            /**
             * An item that left a layout, replaced by a new item with its
             * id: the layout's own transition takes over from it.
             */
            if (
                source &&
                layouts.some((l) => (l as any).exits.has(source)) &&
                layouts.some((l) => l.elements.includes(lead))
            ) {
                return
            }
            const spatial =
                inSpace(lead) ||
                posed.has(lead) ||
                (source && (inSpace(source) || posed.has(source)))
            if (!spatial) return
            skip.add(lead)
            earlier.forEach((e) => skip.add(e))

            if (!source) {
                /**
                 * Shown in both, without a partner: a plain move.
                 */
                const snap = before.get(lead)
                if (snap && !posed.has(lead) && !same(snap, snapshot(lead))) {
                    add(moveInSpace(lead, snap, transitionFor(lead)))
                }
                return
            }

            const from = before.get(source)!
            const layout = layouts.find((l) => l.elements.includes(lead))
            if (layout) {
                let poses = returning.get(layout)
                if (!poses) returning.set(layout, (poses = new Map()))
                const index = layout.elements.indexOf(lead)
                poses.set(index, poseFrom(lead, from))
                /**
                 * A shared element still shown covers the item on its
                 * way back, and fades out as it lands.
                 */
                if (visible(source) && !posed.has(source)) {
                    add(followInSpace(source, lead, transitionFor(lead)))
                }
                return
            }

            const followers =
                visible(source) && !posed.has(source) ? [source] : []
            add(
                moveInSpace(
                    lead,
                    from,
                    transitionFor(lead),
                    followers,
                    !!followers.length
                )
            )
        })

        return { animations, returning }
    }

    return { skip, start }
}

/**
 * Where on a posed item's own plane a point of the screen is, from the
 * frame poses give it: the inverse of how that plane (z = 0) maps to the
 * screen.
 */
function planePoint(m: Mat, x: number, y: number) {
    const h = [m[0], m[1], m[3], m[4], m[5], m[7], m[12], m[13], m[15]]
    const [a, b, c, d, e, f, g, i, k] = h
    const det = a * (e * k - f * i) - b * (d * k - f * g) + c * (d * i - e * g)
    const inv = [
        e * k - f * i,
        c * i - b * k,
        b * f - c * e,
        f * g - d * k,
        a * k - c * g,
        c * d - a * f,
        d * i - e * g,
        b * g - a * i,
        a * e - b * d,
    ].map((n) => n / det)
    const w = inv[6] * x + inv[7] * y + inv[8]
    return [
        (inv[0] * x + inv[1] * y + inv[2]) / w,
        (inv[3] * x + inv[4] * y + inv[5]) / w,
    ]
}

const apply = (m: Mat, x: number, y: number) => {
    const w = m[12] * x + m[13] * y + m[15]
    return [(m[0] * x + m[1] * y + m[3]) / w, (m[4] * x + m[5] * y + m[7]) / w]
}

/**
 * The pose that shows a posed item where `from` was. Within the same
 * perspective, the full turn; across perspectives, where it was on the
 * item's plane, and its size.
 */
function poseFrom(el: HTMLElement, from: Snapshot): Pose {
    const w = el.offsetWidth || 1
    const h = el.offsetHeight || 1
    const slot = frameMatrix(frameOf(el, false))
    const start = frameMatrix(from.frame)
    const inverse = invert(slot)
    const r = inverse && mul(inverse, start)
    const fw = from.width
    const fh = from.height

    if (r && Math.abs(r[12]) + Math.abs(r[13]) + Math.abs(r[14]) < 1e-9) {
        const [cx, cy, cz] = [
            (r[0] * fw) / 2 + (r[1] * fh) / 2 + r[3],
            (r[4] * fw) / 2 + (r[5] * fh) / 2 + r[7],
            (r[8] * fw) / 2 + (r[9] * fh) / 2 + r[11],
        ]
        const sx = Math.hypot(r[0], r[4], r[8])
        const n = (i: number) => r[i] / sx
        return {
            x: cx - w / 2,
            y: cy - h / 2,
            z: cz,
            rotateX:
                (Math.asin(-Math.max(-1, Math.min(1, n(6)))) * 180) / Math.PI,
            rotateY: (Math.atan2(n(2), n(10)) * 180) / Math.PI,
            rotateZ: (Math.atan2(n(4), n(5)) * 180) / Math.PI,
            scale: (sx * fw) / w,
        }
    }

    const [x0, y0] = apply(start, 0, fh / 2)
    const [x1, y1] = apply(start, fw, fh / 2)
    const a = planePoint(slot, x0, y0)
    const b = planePoint(slot, x1, y1)
    return {
        x: (a[0] + b[0]) / 2 - w / 2,
        y: (a[1] + b[1]) / 2 - h / 2,
        scale: Math.hypot(b[0] - a[0], b[1] - a[1]) / w,
    }
}

export { poseOn }
