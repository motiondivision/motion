import { cancelFrame, frame } from "../frameloop"
import { catchUp } from "../frameloop/catch-up"
import { frameData } from "../frameloop/frame-data"
import { liveLayouts } from "../pose/live"
import type { Point2 } from "../pose/math"
import type { PoseLayout } from "../pose/pose"
import { addToScope } from "../scope/active"
import { isMotionValue } from "../value/utils/is-motion-value"
import { motionValue, type MotionValue } from "../value"
import { apply, invert3, type Homography } from "./homography"
import { drawnOffset, planeOf } from "./plane"
import { facePoint } from "./rendered"

/**
 * Where on the target the point is.
 *
 * - `[u, v]`: fractions of its box from the top left. `[0.5, 0.5]` is the
 *   centre, `[1, 0]` the top right. For SVG, of its bounding box.
 * - A number, or a motion value of one: progress along an SVG shape's
 *   outline, from 0 to 1.
 */
export type PointAnchor = [number, number] | number | MotionValue<number>

/**
 * @public
 */
export interface PointOptions {
    /**
     * Whose pixels the point is in: an element's padding box (where its
     * absolutely positioned children are placed), through any transforms
     * it has; an SVG element's user units; or `"viewport"`. Defaults to
     * the target's offset parent, or for SVG, its outermost `<svg>`.
     */
    relativeTo?: Element | "viewport"
}

type Target = Element | PoseLayout

interface Tracked {
    el: Element
    anchor: PointAnchor
    rel: Element | "viewport"
    value: MotionValue<Point2 | null>
    chain: Element[]
    /**
     * Where the element and `relativeTo` were drawn when last computed.
     */
    drawn: number[]
}

const isSVG = (el: Element): el is SVGGraphicsElement =>
    typeof SVGElement !== "undefined" && el instanceof SVGElement

/**
 * The live layout that poses `el` now, and its index there.
 */
function posedBy(el: Element): [PoseLayout, number] | undefined {
    for (const layout of liveLayouts) {
        if (!layout.arrangement || layout.parent !== el.parentElement) continue
        const i = layout.elements.indexOf(el as HTMLElement)
        if (i >= 0) return [layout, i]
    }
}

/**
 * The outermost `<svg>` of an SVG element.
 */
function svgRoot(el: SVGElement): SVGSVGElement {
    let root = (el.ownerSVGElement || el) as SVGSVGElement
    while (root.ownerSVGElement) root = root.ownerSVGElement
    return root
}

const multiply = (a: Homography, b: Homography): Homography => {
    const out: Homography = []
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            out[r * 3 + c] =
                a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]
        }
    }
    return out
}

/**
 * The homography from an element's pixels to the viewport: an HTML
 * element's border box (or with `padding`, its padding box), or an SVG
 * element's user units.
 */
function frameOf(el: Element, padding = false): Homography | undefined {
    if (!isSVG(el)) return planeOf(el, padding, drawnOffset)
    const root = svgRoot(el)
    const m = planeOf(root, false, drawnOffset)
    /**
     * Into the root's user units through any nested `<svg>`s: both
     * screen matrices share whatever CSS does above the root, so it
     * cancels. Then the root's viewBox, into its content box.
     */
    const viewBox = root.getCTM()
    const toRoot =
        el === root
            ? undefined
            : root.getScreenCTM()?.inverse().multiply(el.getScreenCTM()!)
    const ctm = toRoot ? viewBox?.multiply(toRoot) : viewBox
    if (!m || !ctm) return
    const s = getComputedStyle(root)
    return multiply(m, [
        ctm.a,
        ctm.c,
        ctm.e + root.clientLeft + parseFloat(s.paddingLeft),
        ctm.b,
        ctm.d,
        ctm.f + root.clientTop + parseFloat(s.paddingTop),
        0,
        0,
        1,
    ])
}

function anchorPoint(el: Element, anchor: PointAnchor): Point2 | null {
    const a = isMotionValue(anchor) ? anchor.get() : anchor
    if (typeof a === "number") {
        const shape = el as SVGGeometryElement
        /**
         * An empty shape (a path whose `d` an effect hasn't written yet)
         * throws: no point until it has one.
         */
        try {
            const p = shape.getPointAtLength(
                Math.min(1, Math.max(0, a)) * shape.getTotalLength()
            )
            return { x: p.x, y: p.y }
        } catch {
            return null
        }
    }
    const [u, v] = a
    if (isSVG(el)) {
        const box = el.getBBox()
        return { x: box.x + u * box.width, y: box.y + v * box.height }
    }
    const html = el as HTMLElement
    return { x: u * html.offsetWidth, y: v * html.offsetHeight }
}

function compute({ el, rel, anchor, chain }: Tracked): Point2 | null {
    const local = anchorPoint(el, anchor)
    if (!local) return null

    /**
     * Not shown while it, or a posed item it's in, is hidden.
     */
    let own: [PoseLayout, number] | undefined
    for (const e of chain) {
        if (e === rel) break
        const posed = posedBy(e)
        if (posed && !posed[0].painted(posed[1])) return null
        if (e === el) own = posed
    }

    /**
     * A posed item in its own pose's parent: declared, no reads.
     */
    if (own && rel === own[0].parent) {
        return facePoint(own[0], own[1], 0, 0, local.x, local.y)
    }

    const m = frameOf(el)
    const q = m ? apply(m, local.x, local.y) : null
    if (!q || rel === "viewport") return q
    const r = frameOf(rel, true)
    const inverse = r && invert3(r)
    return inverse ? apply(inverse, q.x, q.y) : null
}

/**
 * Where the element and `relativeTo` are drawn: if this changes,
 * something moved them.
 */
function drawnOf({ el, rel }: Tracked) {
    const out: number[] = []
    for (const e of rel === "viewport" ? [el] : [el, rel]) {
        const r = e.getBoundingClientRect()
        out.push(r.left, r.top, r.width, r.height)
    }
    return out
}

const tracked = new Set<Tracked>()
const dirty = new Set<Tracked>()

function update(t: Tracked) {
    const next = compute(t)
    t.drawn = drawnOf(t)
    const prev = t.value.get()
    if (
        (next === null) !== (prev === null) ||
        (next && prev && (next.x !== prev.x || next.y !== prev.y))
    ) {
        t.value.set(next)
    }
}

function flush() {
    for (const t of dirty) {
        dirty.delete(t)
        if (tracked.has(t)) update(t)
    }
}

/**
 * Recompute dirty points, then run the preRender and render work their
 * changes schedule, so what depends on them is written before paint.
 * For changes found after the frame's own writes.
 */
const flushNow = () => {
    queued = false
    /**
     * What a catch up writes can move other points: settle them too, a
     * few passes at most.
     */
    for (let i = 0; i < 3 && dirty.size; i++) catchUp(flush)
}

let queued = false

/**
 * A style or class change: Motion's own writes land in render, so the
 * point is recomputed in postRender, or for changes between frames, in
 * a microtask, which the browser runs before it paints.
 */
function invalidate(t: Tracked) {
    dirty.add(t)
    if (frameData.isProcessing) {
        frame.postRender(flushNow, false, true)
    } else if (!queued) {
        queued = true
        queueMicrotask(flushNow)
    }
}

/**
 * Each frame, before Motion's writes: anything that moved an element
 * without a style change in its ancestry (a native animation, a layout
 * shift from a sibling, scrolling, resizing) changes where it's drawn.
 * Points recomputed here are read by this frame's preRender and render.
 */
function check() {
    for (const t of tracked) {
        const now = drawnOf(t)
        if (now.some((v, i) => v !== t.drawn[i])) dirty.add(t)
    }
    flush()
}

function chainOf(el: Element | "viewport") {
    const chain: Element[] = []
    for (
        let e: Element | null = el === "viewport" ? null : el;
        e;
        e = e.parentElement
    ) {
        chain.push(e)
    }
    return chain
}

/**
 * A motion value of where a point on an element is shown, as `{ x, y }`,
 * including while it's animating: by transforms, poses, layout
 * animations, scrolling or resizing. `null` while it isn't shown.
 *
 * ```javascript
 * const corner = point(card, [1, 0], { relativeTo: overlay })
 *
 * styleEffect(tooltip, {
 *     x: transformValue(() => corner.get()?.x ?? 0),
 *     y: transformValue(() => corner.get()?.y ?? 0),
 * })
 * ```
 *
 * A posed item in its own layout's parent follows its declared pose,
 * from the shared rendered geometry, without reading the DOM. Other
 * points are measured from layout and computed styles, without adding
 * anything to the DOM, when something that can move them changes: a
 * style or class change in their ancestry (recomputed before the next
 * paint, with what depends on them), or a change in where the element
 * or `relativeTo` is drawn, checked each frame while the point is
 * followed (native animations, layout shifts, scrolling, resizing).
 * Call `destroy()` on the value to stop following.
 *
 * @public
 */
export function point(
    element: Element,
    anchor?: PointAnchor,
    options?: PointOptions
): MotionValue<Point2 | null>
export function point(
    layout: PoseLayout,
    element: Element,
    anchor?: PointAnchor,
    options?: PointOptions
): MotionValue<Point2 | null>
export function point(
    target: Target,
    ...args: any[]
): MotionValue<Point2 | null> {
    /**
     * `point(layout, card)` is in the layout's parent by default.
     */
    if (!(target instanceof Element)) {
        const [el, anchor, options] = args
        return point(el, anchor, { relativeTo: target.parent, ...options })
    }
    const [anchor = [0.5, 0.5], options = {}] = args as [
        PointAnchor?,
        PointOptions?
    ]
    const el = target
    const rel =
        options.relativeTo ||
        (isSVG(el)
            ? svgRoot(el)
            : ((el as HTMLElement).offsetParent as HTMLElement | null) ||
              "viewport")

    const value = motionValue<Point2 | null>(null)
    const chain = [...new Set([...chainOf(el), ...chainOf(rel)])]
    const t: Tracked = { el, anchor, rel, value, chain, drawn: [] }
    if (!tracked.size) frame.read(check, true)
    tracked.add(t)

    /**
     * A style, class or SVG geometry change on it or an ancestor,
     * Motion's own writes included.
     */
    const mutations = new MutationObserver(() => invalidate(t))
    for (const e of chain) {
        mutations.observe(e, {
            attributeFilter: [
                "style",
                "class",
                "transform",
                "d",
                "points",
                "x",
                "y",
                "cx",
                "cy",
                "r",
                "width",
                "height",
                "viewBox",
            ],
        })
    }
    const offAnchor = isMotionValue(anchor)
        ? anchor.on("change", () => invalidate(t))
        : undefined

    update(t)

    const stop = () => {
        if (!tracked.delete(t)) return
        dirty.delete(t)
        mutations.disconnect()
        offAnchor?.()
        if (!tracked.size) cancelFrame(check)
    }
    value.on("destroy", stop)
    addToScope(() => value.destroy())

    return value
}
