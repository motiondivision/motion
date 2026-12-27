import type { Point2 } from "../pose/math"
import { apply, invert3, type Homography } from "./homography"

/**
 * Where an element's plane is on screen, from its layout and the
 * transforms CSS gives it and its ancestors. Nothing is added to the
 * DOM, so selectors like `:empty` and `:last-child` are unchanged by
 * measuring.
 *
 * This is the one coordinate conversion for points, pointer samples
 * and drags.
 */

const isSet = (value?: string) => !!value && value !== "none"

const translation = (x: number, y: number, z = 0) =>
    new DOMMatrix().translateSelf(x, y, z)

/**
 * `translate`, `rotate`, `scale` then `transform`, about the transform
 * origin, as CSS composes them.
 */
function ownTransform(
    e: Element,
    s: CSSStyleDeclaration
): DOMMatrix | undefined {
    const { transform, translate, rotate, scale } = s
    if (!isSet(transform) && !isSet(translate) && !isSet(rotate) && !isSet(scale))
        return
    const [ox, oy, oz = 0] = s.transformOrigin.split(" ").map(parseFloat)
    const m = translation(ox, oy, oz)
    if (isSet(translate)) {
        const size = [
            (e as HTMLElement).offsetWidth || 0,
            (e as HTMLElement).offsetHeight || 0,
        ]
        m.translateSelf(
            ...translate
                .split(" ")
                .map(
                    (v, i) =>
                        parseFloat(v) * (v.endsWith("%") ? size[i] / 100 : 1)
                )
        )
    }
    if (isSet(rotate)) {
        /**
         * `45deg`, `y 45deg` or `1 1 0 45deg`.
         */
        const [a, b, c, d] = rotate.split(" ")
        if (d) m.rotateAxisAngleSelf(+a, +b, +c, parseFloat(d))
        else if (b) {
            m.rotateAxisAngleSelf(+(a === "x"), +(a === "y"), +(a === "z"), parseFloat(b))
        } else m.rotateSelf(parseFloat(a))
    }
    if (isSet(scale)) m.scaleSelf(...scale.split(" ").map(parseFloat))
    if (isSet(transform)) m.multiplySelf(new DOMMatrix(transform))
    return m.translateSelf(-ox, -oy, -oz)
}

/**
 * The top left of an element's border box in the page, before any
 * transforms: offsets don't change when an element is transformed. A
 * fixed element without an offset parent is in the viewport. One
 * without offsets, like an outer `<svg>`, has none.
 */
function position(e: Element) {
    if (!("offsetLeft" in e)) return
    let x = 0,
        y = 0
    for (let n = e as HTMLElement | null; n; ) {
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
 * Whether an element is the containing block of absolutely positioned
 * descendants, or with `fixed`, of fixed ones.
 */
const contains = (s: CSSStyleDeclaration, fixed: boolean) =>
    (!fixed && s.position !== "static") ||
    [s.transform, s.translate, s.rotate, s.scale, s.perspective, s.filter, (s as any).backdropFilter].some(isSet) ||
    s.transformStyle === "preserve-3d" ||
    /transform|perspective|filter/.test(s.willChange) ||
    /paint|layout|strict|content/.test(s.contain)

/**
 * The offset in its parent of an element without layout offsets (an
 * outer `<svg>`): the one that draws its box where the browser does.
 */
export function drawnOffset(
    e: Element,
    above: DOMMatrix,
    own: DOMMatrix | undefined
): [number, number] {
    const r = e.getBoundingClientRect()
    const w = (e as SVGSVGElement).clientWidth || r.width
    const h = (e as SVGSVGElement).clientHeight || r.height
    const corner = (ox: number, oy: number) => {
        const m = above.multiply(translation(ox, oy))
        if (own) m.multiplySelf(own)
        let left = Infinity,
            top = Infinity
        for (const [x, y] of [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
        ]) {
            const p = m.transformPoint(new DOMPoint(x, y))
            left = Math.min(left, p.x / p.w)
            top = Math.min(top, p.y / p.w)
        }
        return [left - r.left, top - r.top]
    }
    let o = [0, 0]
    for (let i = 0; i < 8; i++) {
        const [fx, fy] = corner(o[0], o[1])
        if (Math.abs(fx) + Math.abs(fy) < 1e-3) break
        const [ax, ay] = corner(o[0] + 1, o[1])
        const [bx, by] = corner(o[0], o[1] + 1)
        const j11 = ax - fx,
            j12 = bx - fx,
            j21 = ay - fy,
            j22 = by - fy
        const det = j11 * j22 - j12 * j21
        if (Math.abs(det) < 1e-9) break
        o = [
            o[0] - (fx * j22 - j12 * fy) / det,
            o[1] - (j11 * fy - fx * j21) / det,
        ]
    }
    return o as [number, number]
}

/**
 * Whether an element keeps its children in 3D. Grouping properties
 * flatten them, whatever its `transform-style`.
 */
const keeps3d = (s: CSSStyleDeclaration) =>
    s.transformStyle === "preserve-3d" &&
    s.overflow === "visible" &&
    s.opacity === "1" &&
    !isSet(s.filter) &&
    !isSet(s.clipPath) &&
    !isSet(s.mask) &&
    s.isolation !== "isolate" &&
    s.mixBlendMode === "normal" &&
    !isSet((s as any).backdropFilter) &&
    !/paint|strict|content/.test(s.contain)

type OffsetOf = typeof drawnOffset

/**
 * The 4x4 matrix from `el`'s border box pixels to the viewport.
 * `offsetOf` places elements without layout offsets (outer `<svg>`s);
 * without it they're placed at their parent's origin, so callers that
 * never meet one don't carry it.
 */
function matrixOf(el: Element, offsetOf?: OffsetOf): DOMMatrix {
    /**
     * Built from the top down, so each element's offset in its parent
     * can be found once its parent's matrix is known.
     */
    const chain: Element[] = []
    for (let e: Element | null = el; e; e = e.parentElement) chain.push(e)
    const styles = chain.map((e) => getComputedStyle(e))
    const owns = chain.map((e, i) => ownTransform(e, styles[i]))

    /**
     * Nothing transformed: where the page draws it, to the subpixel.
     */
    if (!owns.some(Boolean) && !styles.some((s) => isSet(s.perspective))) {
        const r = el.getBoundingClientRect()
        return translation(r.left, r.top)
    }

    let m = new DOMMatrix()
    let parentPos: number[] = [0, 0]

    for (let i = chain.length - 1; i >= 0; i--) {
        const e = chain[i]
        const s = styles[i]
        const own = owns[i]
        let step = new DOMMatrix()
        const parent = chain[i + 1]

        if (parent) {
            const ps = styles[i + 1]
            /**
             * Content scrolls within its parent. Out of flow elements
             * don't scroll with ancestors below their containing block,
             * so those are put back.
             */
            let x = -parent.scrollLeft
            let y = -parent.scrollTop
            const fixed = s.position === "fixed"
            if (fixed || s.position === "absolute") {
                for (let j = i + 1; j < chain.length; j++) {
                    if (contains(styles[j], fixed)) break
                    x += chain[j].scrollLeft
                    y += chain[j].scrollTop
                }
            }
            step.translateSelf(x, y)

            /**
             * A parent's perspective applies to its children.
             */
            const d = parseFloat(ps.perspective)
            if (d) {
                const [ox, oy] = ps.perspectiveOrigin.split(" ").map(parseFloat)
                const lens = new DOMMatrix()
                lens.m34 = -1 / d
                step = translation(ox, oy)
                    .multiplySelf(lens)
                    .multiplySelf(translation(-ox, -oy))
                    .multiplySelf(step)
            }
        }

        const above = m.multiply(step)
        let pos = position(e)
        if (!pos) {
            const [ox, oy] = offsetOf ? offsetOf(e, above, own) : [0, 0]
            pos = [parentPos[0] + ox, parentPos[1] + oy]
        }
        above.multiplySelf(
            translation(pos[0] - parentPos[0], pos[1] - parentPos[1])
        )
        if (own) above.multiplySelf(own)
        m = above

        /**
         * Unless it keeps 3D, an element draws its children flat into
         * its own plane.
         */
        if (i && !keeps3d(s)) {
            m.m31 = m.m32 = m.m33 = m.m34 = 0
        }

        parentPos = pos
    }
    return m
}

/**
 * The homography from pixels of `el` to the viewport: its border box,
 * or with `padding`, its padding box (where its absolutely positioned
 * children are placed). Nothing when it can't be measured, as without
 * layout.
 */
export function planeOf(
    el: Element,
    padding = false,
    offsetOf?: OffsetOf
): Homography | undefined {
    if (typeof DOMMatrix === "undefined" || !el.isConnected) return
    const m = matrixOf(el, offsetOf)
    if (padding) {
        m.translateSelf(
            (el as HTMLElement).clientLeft || 0,
            (el as HTMLElement).clientTop || 0
        )
    }
    /**
     * Flat in-plane points: z is 0, so x, y and w are all there is.
     */
    return [m.m11, m.m21, m.m41, m.m12, m.m22, m.m42, m.m14, m.m24, m.m44]
}

/**
 * Convert viewport points into `element`'s padding box pixels, through
 * any transforms, perspective and scrolling of it and its ancestors.
 *
 * `measure()` measures once and returns a pure conversion, so a batch
 * of points costs one measurement. An element that can't be measured
 * (no layout, as in JSDOM) is read as untransformed.
 */
export function localPoint(element: Element) {
    const measure = (): ((point: Point2) => Point2) => {
        const m = planeOf(element, true)
        const inverse = m && invert3(m)
        if (!inverse) {
            const r = element.getBoundingClientRect()
            return (point) => ({ x: point.x - r.left, y: point.y - r.top })
        }
        return (point) =>
            apply(inverse, point.x, point.y) || { x: NaN, y: NaN }
    }
    const convert = (point: Point2) => measure()(point)
    convert.measure = measure
    convert.element = element
    return convert
}
