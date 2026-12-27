import { frame, frameSteps } from "../frameloop"
import { frameData } from "../frameloop/frame-data"
import { liveLayouts } from "../pose/live"
import type { Point2 } from "../pose/math"
import type { PoseLayout } from "../pose/pose"
import { addToScope } from "../scope/active"
import { isMotionValue } from "../value/utils/is-motion-value"
import { motionValue, type MotionValue } from "../value"
import { facePoint } from "./face"
import { apply, invert3, squareTo, type Homography } from "./homography"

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
    animated?: boolean
}

const isSVG = (el: Element): el is SVGGraphicsElement =>
    typeof SVGElement !== "undefined" && el instanceof SVGElement

/**
 * The live layout that poses `el` now, and its index there.
 */
function posedBy(el: Element): [PoseLayout, number] | undefined {
    for (const layout of liveLayouts) {
        if (!layout.arrangement) continue
        const i = layout.elements.indexOf(el as HTMLElement)
        if (i >= 0) return [layout, i]
    }
}

/**
 * Elements that can't hold the probes that measure their plane.
 */
const replaced =
    /^(IMG|VIDEO|CANVAS|INPUT|IFRAME|TEXTAREA|SELECT|BR|HR|EMBED|OBJECT|AUDIO)$/

const isSet = (value?: string) => !!value && value !== "none"

/**
 * The nearest element, from `el` up, that absolutely positioned children
 * are placed in: the plane its probes measure.
 */
function containingBlock(el: Element | null): HTMLElement {
    for (let e = el as HTMLElement | null; e && e !== document.body; ) {
        const s = getComputedStyle(e)
        if (
            s.position !== "static" ||
            isSet(s.transform) ||
            isSet(s.translate) ||
            isSet(s.rotate) ||
            isSet(s.scale) ||
            isSet(s.perspective) ||
            isSet(s.filter) ||
            /transform|perspective/.test(s.willChange) ||
            /paint|layout|strict|content/.test(s.contain)
        ) {
            return e
        }
        e = e.parentElement
    }
    return document.documentElement
}

/**
 * An element's border box in the page's layout, before transforms.
 */
function layoutPosition(e: HTMLElement): [number, number] {
    let x = 0,
        y = 0
    for (let n: HTMLElement | null = e; n; ) {
        x += n.offsetLeft
        y += n.offsetTop
        const p = n.offsetParent as HTMLElement | null
        if (p) {
            x += p.clientLeft
            y += p.clientTop
        }
        n = p
    }
    return [x, y]
}

/**
 * The top left of `el`'s border box in `host`'s padding box, where
 * `host` is an ancestor (or itself) that nothing between transforms.
 */
function offsetIn(el: HTMLElement, host: HTMLElement): [number, number] {
    if (el === host) return [-host.clientLeft, -host.clientTop]
    const [ex, ey] = layoutPosition(el)
    const [hx, hy] =
        host === document.documentElement ? [0, 0] : layoutPosition(host)
    let x = ex - hx - host.clientLeft
    let y = ey - hy - host.clientTop
    for (let n = el.parentElement; n && n !== host; n = n.parentElement) {
        x -= n.scrollLeft
        y -= n.scrollTop
    }
    return [x, y]
}

/**
 * Probes: four invisible, zero-size elements at known places in a
 * plane. Where the browser draws them gives that plane's homography,
 * through every transform and perspective above it.
 */
const S = 100
const probes = new Map<Element, { nodes: Element[]; users: number }>()
const corners = [
    [0, 0],
    [S, 0],
    [S, S],
    [0, S],
]

function probesOf(host: Element) {
    let entry = probes.get(host)
    if (!entry) {
        const svg = isSVG(host)
        const nodes = corners.map(([x, y]) => {
            let node: Element
            if (svg) {
                node = document.createElementNS(host.namespaceURI, "rect")
                /**
                 * WebKit puts a zero-size shape at the svg's origin, so
                 * this is a tiny square, read at its centre.
                 */
                for (const [k, v] of Object.entries({
                    x: x - 0.005,
                    y: y - 0.005,
                    width: 0.01,
                    height: 0.01,
                    fill: "none",
                })) {
                    node.setAttribute(k, String(v))
                }
            } else {
                node = document.createElement("i")
                ;(node as HTMLElement).style.cssText = `position:absolute!important;display:block!important;left:${x}px!important;top:${y}px!important;width:0!important;height:0!important;margin:0!important;padding:0!important;border:0!important;transform:none!important;translate:none!important;rotate:none!important;scale:none!important`
            }
            node.setAttribute("aria-hidden", "true")
            ;(node as HTMLElement).style.pointerEvents = "none"
            ;(node as HTMLElement).style.visibility = "hidden"
            host.appendChild(node)
            return node
        })
        probes.set(host, (entry = { nodes, users: 0 }))
    }
    return entry
}

const holdProbes = (host: Element) => probesOf(host).users++

function dropProbes(host: Element) {
    const entry = probes.get(host)
    if (!entry || --entry.users > 0) return
    entry.nodes.forEach((n) => n.remove())
    probes.delete(host)
}

/**
 * Homographies measured in this pass, as several points often share a
 * plane.
 */
const planes = new Map<Element, Homography | undefined>()

function planeOf(host: Element): Homography | undefined {
    if (planes.has(host)) return planes.get(host)
    const quad = probesOf(host).nodes.map((n) => {
        const r = n.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    const m = squareTo(quad, S)
    planes.set(host, m)
    return m
}

/**
 * The hosts a point measured, so their probes stay while it lives.
 */
let measuring: Set<Element> | undefined

function measure(host: Element) {
    measuring?.add(host)
    return planeOf(host)
}

/**
 * The outermost `<svg>` of an SVG element.
 */
function svgRoot(el: SVGElement): SVGSVGElement {
    let root = (el.ownerSVGElement || el) as SVGSVGElement
    while (root.ownerSVGElement) root = root.ownerSVGElement
    return root
}

/**
 * A point in an SVG element's user units, in the viewport.
 */
function svgToViewport(
    el: SVGGraphicsElement,
    x: number,
    y: number
): Point2 | null {
    const root = svgRoot(el)
    const m = measure(root)
    if (!m) return null
    /**
     * Into the root's user units. Both screen matrices share whatever
     * the browser does with CSS transforms above the root, so it cancels.
     */
    const probe = probes.get(root)!.nodes[0] as SVGGraphicsElement
    const toProbe = probe.getScreenCTM()?.inverse()
    const own = el === root ? undefined : el.getScreenCTM()
    /**
     * The probes are children of the root, so its own user units need
     * no conversion.
     */
    const p =
        el === root || !toProbe || !own
            ? { x, y }
            : new DOMPoint(x, y).matrixTransform(toProbe.multiply(own))
    return apply(m, p.x, p.y)
}

/**
 * A point in `el`'s border box (pixels from its top left), in the
 * viewport. Posed elements, and elements laid out inside them, use their
 * declared poses. Everything else is measured.
 */
function toViewport(el: Element, x: number, y: number): Point2 | null {
    if (isSVG(el)) return svgToViewport(el, x, y)
    const html = el as HTMLElement

    const posed = posedBy(html)
    if (posed) {
        const [layout, i] = posed
        const p = facePoint(layout, i, 0, 0, x, y)
        const parent = layout.parent
        return (
            p && toViewport(parent, p.x + parent.clientLeft, p.y + parent.clientTop)
        )
    }

    /**
     * A replaced element can't hold probes, so its own transform, if
     * any, is applied here, flat, and its parent's plane is measured.
     */
    let own: DOMMatrix | undefined
    let host: HTMLElement
    if (replaced.test(html.tagName)) {
        const s = getComputedStyle(html)
        if (isSet(s.transform)) {
            const [ox, oy] = s.transformOrigin.split(" ").map(parseFloat)
            own = new DOMMatrix()
                .translateSelf(ox, oy)
                .multiplySelf(new DOMMatrix(s.transform))
                .translateSelf(-ox, -oy)
        }
        host = containingBlock(html.parentElement)
    } else {
        host = containingBlock(html)
    }
    if (own) {
        const p = new DOMPoint(x, y).matrixTransform(own)
        x = p.x / (p.w || 1)
        y = p.y / (p.w || 1)
    }
    const [ox, oy] = offsetIn(html, host)
    x += ox
    y += oy

    /**
     * Laid out flat in a posed element: carry on through its pose.
     */
    if (host !== html && posedBy(host)) {
        return toViewport(host, x + host.clientLeft, y + host.clientTop)
    }
    const m = measure(host)
    return m ? apply(m, x, y) : null
}

/**
 * The homography from `rel`'s pixels (padding box, or SVG user units)
 * to the viewport.
 */
function frameOf(rel: Element): Homography | undefined {
    const svg = isSVG(rel)
    const dx = svg ? 0 : (rel as HTMLElement).clientLeft
    const dy = svg ? 0 : (rel as HTMLElement).clientTop
    const quad: Point2[] = []
    for (const [x, y] of corners) {
        const p = toViewport(rel, x + dx, y + dy)
        if (!p) return
        quad.push(p)
    }
    return squareTo(quad, S)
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

function compute(t: Tracked): Point2 | null {
    const { el, rel } = t
    const local = anchorPoint(el, t.anchor)
    if (!local) return null

    /**
     * A posed item in its own pose's parent: all declared, no reads.
     */
    const posed = !isSVG(el) && posedBy(el)
    if (posed && rel === posed[0].parent) {
        return facePoint(posed[0], posed[1], 0, 0, local.x, local.y)
    }

    const q = toViewport(el, local.x, local.y)
    if (!q || rel === "viewport") return q
    const m = frameOf(rel)
    const inverse = m && invert3(m)
    return inverse ? apply(inverse, q.x, q.y) : null
}

/**
 * Whether an element in the chain has a running animation the browser
 * plays itself (WAAPI, CSS), which changes no attribute to observe.
 */
const isAnimated = (chain: Element[]) =>
    chain.some((e) =>
        e.getAnimations?.().some((a) => a.playState === "running")
    )

const tracked = new Set<Tracked>()
const dirty = new Set<Tracked>()
const hostsOf = new Map<Tracked, Set<Element>>()

function update(t: Tracked) {
    const hosts = new Set<Element>()
    measuring = hosts
    let next: Point2 | null = null
    try {
        next = compute(t)
    } finally {
        measuring = undefined
    }
    const previous = hostsOf.get(t)
    hosts.forEach((h) => previous?.has(h) || holdProbes(h))
    previous?.forEach((h) => hosts.has(h) || dropProbes(h))
    hostsOf.set(t, hosts)

    const prev = t.value.get()
    if (
        (next === null) !== (prev === null) ||
        (next && prev && (next.x !== prev.x || next.y !== prev.y))
    ) {
        t.value.set(next)
    }
}

/**
 * Recompute dirty points now, then write what depends on them in this
 * same frame, before paint.
 */
function flush() {
    if (!dirty.size) return
    const batch = [...dirty]
    dirty.clear()
    for (const t of batch) {
        if (!tracked.has(t)) continue
        update(t)
        t.animated = isAnimated(t.chain)
    }
    planes.clear()
    /**
     * Derived values update in preRender and styles are written in
     * render. Run both again for what changed here.
     */
    frameSteps.preRender.process(frameData)
    frameSteps.render.process(frameData)
    for (const t of tracked) if (t.animated) invalidate(t, true)
}

let queued = false

/**
 * Points are recomputed once the frame's writes are done: in postRender
 * during a frame, or straight away for observers and events between
 * frames, which the browser runs before it paints.
 */
function invalidate(t: Tracked, nextFrame = false) {
    dirty.add(t)
    if (nextFrame || frameData.isProcessing) {
        frame.postRender(flush, false, !nextFrame)
    } else if (!queued) {
        queued = true
        queueMicrotask(() => {
            queued = false
            if (frameData.isProcessing) frame.postRender(flush, false, true)
            else flush()
        })
    }
}

let windowUsers = 0
const invalidateAll = () => tracked.forEach((t) => invalidate(t))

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
 * Posed elements, and elements laid out flat inside them, follow their
 * declared poses without reading the DOM. Other elements are measured
 * when something that can move them changes. Call `destroy()` on the
 * value to stop following.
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
    const a = anchor
    const rel =
        options.relativeTo ||
        (isSVG(el)
            ? svgRoot(el)
            : ((el as HTMLElement).offsetParent as HTMLElement | null) ||
              "viewport")

    const value = motionValue<Point2 | null>(null)
    const chain = [...new Set([...chainOf(el), ...chainOf(rel)])]
    const t: Tracked = { el, anchor: a, rel, value, chain }
    tracked.add(t)

    /**
     * What can move it: a style, class or SVG geometry change on it or
     * an ancestor (Motion's own writes included), a resize, a scroll.
     */
    const onChange = () => invalidate(t)
    const mutations = new MutationObserver(onChange)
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
    const sizes = new ResizeObserver(onChange)
    sizes.observe(el)
    if (rel !== "viewport") sizes.observe(rel)
    if (!windowUsers++) {
        addEventListener("scroll", invalidateAll, { capture: true, passive: true })
        addEventListener("resize", invalidateAll)
    }
    const offAnchor = isMotionValue(a) ? a.on("change", onChange) : undefined

    update(t)
    t.animated = isAnimated(chain)
    planes.clear()
    if (t.animated) invalidate(t, true)

    const stop = () => {
        if (!tracked.delete(t)) return
        dirty.delete(t)
        mutations.disconnect()
        sizes.disconnect()
        offAnchor?.()
        hostsOf.get(t)?.forEach(dropProbes)
        hostsOf.delete(t)
        if (!--windowUsers) {
            removeEventListener("scroll", invalidateAll, { capture: true })
            removeEventListener("resize", invalidateAll)
        }
    }
    value.on("destroy", stop)
    addToScope(() => value.destroy())

    return value
}
