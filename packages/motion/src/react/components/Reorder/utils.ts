import type { Box } from "../../../render/VisualElement"
import { visualElementStore } from "../../../render/store"

export interface Point {
    x: number
    y: number
}

export const centreOf = ({ x, y }: Box): Point => ({
    x: (x.min + x.max) / 2,
    y: (y.min + y.max) / 2,
})

export const isInside = ({ x, y }: Box, p: Point) =>
    p.x >= x.min && p.x < x.max && p.y >= y.min && p.y < y.max

export const isEmpty = ({ x, y }: Box) => x.max === x.min && y.max === y.min

/**
 * An element's box in the viewport, as drawn.
 */
export const measureVisual = (element?: Element | null): Box => {
    const {
        left = 0,
        right = 0,
        top = 0,
        bottom = 0,
    } = element?.getBoundingClientRect() || {}
    return { x: { min: left, max: right }, y: { min: top, max: bottom } }
}

/**
 * The layout boxes of elements in the viewport: measured without their own
 * transforms (drag offsets, layout animations), through their visual
 * element when they have one. Writes all, reads all, then restores all, so
 * the browser lays out once.
 */
export const measure = (elements: (HTMLElement | null | undefined)[]) => {
    const transforms = elements.map((element) => {
        const style = element?.style
        const transform = style?.transform
        style && (style.transform = "none")
        return transform
    })
    const boxes = elements.map((element): Box => {
        const ve: any = element && visualElementStore.get(element)
        return ve?.measureViewportBox
            ? ve.measureViewportBox()
            : measureVisual(element)
    })
    elements.forEach(
        (element, i) => element && (element.style.transform = transforms[i]!)
    )
    return boxes
}

export const isSame = (a?: any[], b?: any[]) =>
    !!a && !!b && a.length === b.length && a.every((value, i) => value === b[i])

/**
 * Writes `order` (a reordered `shown`, the values that have items, in
 * their `values` order) back into the slots those values held in
 * `values`. Values without items keep their slots.
 */
export const fillSlots = (values: any[], shown: any[], order: any[]) => {
    let i = 0
    const isShown = new Set(shown)
    return values.map((value) => (isShown.has(value) ? order[i++] : value))
}

/**
 * Moves the shown value at `from` to `to`, among the shown values only.
 */
export const moveShown = (
    values: any[],
    shown: any[],
    from: number,
    to: number
) => {
    const order = shown.slice()
    order.splice(to, 0, order.splice(from, 1)[0])
    return fillSlots(values, shown, order)
}
