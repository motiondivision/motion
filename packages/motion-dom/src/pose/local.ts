import type { Point2 } from "./math"

/**
 * Convert viewport points to an element's own pixels, through any
 * transforms, perspective and scrolling of it and its ancestors.
 *
 * Four zero-size probes at the element's corners measure where its
 * plane is on screen. They're added for the length of a gesture. An
 * element that can't be measured (no layout, as in JSDOM) is read as
 * untransformed.
 */
export function localPoint(element: HTMLElement) {
    /**
     * Probes are positioned by the element's containing block, which is
     * the element itself only if it's positioned or transformed. A static
     * element shares its containing block's plane, offset by a translation.
     */
    const host = containingBlock(element)
    const probes = [0, 1, 2, 3].map((i) => {
        const probe = document.createElement("i")
        probe.style.cssText = `position:absolute;width:0;height:0;margin:0;padding:0;border:0;pointer-events:none;visibility:hidden;left:${
            i === 1 || i === 2 ? 100 : 0
        }%;top:${i > 1 ? 100 : 0}%`
        ;(host || document.body).appendChild(probe)
        return probe
    })

    /**
     * Measure where the plane is now, and return a pure conversion for
     * that measurement, so a batch of points costs one measurement.
     */
    const measure = (): ((point: Point2) => Point2) => {
        const [a, b, c, d] = probes.map((p) => p.getBoundingClientRect())
        const box = host || document.documentElement
        const w = box.clientWidth
        const h = box.clientHeight

        /**
         * The projective map from the unit square to the four corners.
         */
        const dx1 = b.x - c.x,
            dx2 = d.x - c.x,
            dx3 = a.x - b.x + c.x - d.x
        const dy1 = b.y - c.y,
            dy2 = d.y - c.y,
            dy3 = a.y - b.y + c.y - d.y
        const k = dx1 * dy2 - dx2 * dy1
        if (!w || !h || Math.abs(k) < 1e-9) {
            const r = element.getBoundingClientRect()
            return (point) => ({ x: point.x - r.left, y: point.y - r.top })
        }
        const g = (dx3 * dy2 - dx2 * dy3) / k
        const hh = (dx1 * dy3 - dx3 * dy1) / k
        const A = b.x - a.x + g * b.x,
            B = d.x - a.x + hh * d.x
        const D = b.y - a.y + g * b.y,
            E = d.y - a.y + hh * d.y

        return (point) => {
            const m11 = A - g * point.x,
                m12 = B - hh * point.x
            const m21 = D - g * point.y,
                m22 = E - hh * point.y
            const rx = point.x - a.x,
                ry = point.y - a.y
            const det = m11 * m22 - m12 * m21
            return {
                x: ((rx * m22 - m12 * ry) / det) * w,
                y: ((m11 * ry - rx * m21) / det) * h,
            }
        }
    }

    const convert = (point: Point2) => measure()(point)
    convert.measure = measure
    convert.stop = () => probes.forEach((p) => p.remove())
    return convert
}

function containingBlock(element: HTMLElement) {
    for (let e: HTMLElement | null = element; e; e = e.parentElement) {
        const style = getComputedStyle(e)
        if (
            style.position !== "static" ||
            isSet(style.transform) ||
            isSet(style.perspective) ||
            isSet(style.filter)
        ) {
            return e
        }
    }
}

const isSet = (value?: string) => !!value && value !== "none"
