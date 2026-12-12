import type { RefObject } from "react"
import type { Point } from "../types"

/**
 * A `transformPagePoint` that undoes the computed transform (scale, rotate,
 * skew, 3D rotation) of the referenced ancestor. The transform is read on
 * each call, so animated ancestors work. Translation is ignored: pointer
 * movement is measured as differences between points.
 */
export const correctParentTransform =
    (ref: RefObject<Element | null>) =>
    (point: Point): Point => {
        const element = ref.current
        const transform = element && getComputedStyle(element).transform
        if (!transform || transform === "none") return point

        const m = transform.slice(transform.indexOf("(") + 1).split(",")
        const is3d = m.length > 6
        const a = +m[0]
        const b = +m[1]
        const c = +m[is3d ? 4 : 2]
        const d = +m[is3d ? 5 : 3]
        const det = a * d - b * c
        if (!det) return point

        return {
            x: (d * point.x - c * point.y) / det,
            y: (a * point.y - b * point.x) / det,
        }
    }

/**
 * A `transformPagePoint` that converts page movement into the user units of
 * an `<svg>` whose `viewBox` differs from its rendered size.
 */
export const transformViewBoxPoint =
    (ref: RefObject<SVGSVGElement | null>) =>
    (point: Point): Point => {
        const svg = ref.current
        const viewBox = svg?.viewBox?.baseVal
        if (!viewBox || !viewBox.width || !viewBox.height) return point
        const { width, height } = svg.getBoundingClientRect()
        return {
            x: width ? (point.x * viewBox.width) / width : point.x,
            y: height ? (point.y * viewBox.height) / height : point.y,
        }
    }
