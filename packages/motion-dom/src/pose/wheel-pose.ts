import type { WheelOptions } from "../gestures/wheel"
import { wheel as wheelValue } from "../gestures/wheel"
import { addToScope } from "../scope/active"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"
import type { PoseLayout } from "./pose"
import { facePoint } from "./surface"

/**
 * How many pixels the item at the front (the item at the value, with
 * a count of one item a page) moves on screen when the value
 * changes by `1`, measured along its path at the current value. Negative,
 * as content scrolled by the wheel follows it.
 */
export function pixelsPerUnit(layout: PoseLayout) {
    const [v] = layout.read()
    const i = Math.max(
        0,
        Math.min(layout.elements.length - 1, Math.round(v) - layout.first)
    )
    const sample = facePoint(layout, i, 0, 0, false)
    const h = 0.01
    const a = sample([v - h])
    const b = sample([v + h])
    if (!a || !b) return 0
    const d = Math.hypot(b.x - a.x, b.y - a.y) / (2 * h)
    /**
     * Content that moves against the value (a shelf, where a higher page
     * moves items left) follows a wheel that scrolls right.
     */
    return (b.x - a.x || b.y - a.y) < 0 ? -d : d
}

/**
 * Scroll an arrangement of one value with the wheel or trackpad. Called
 * by `wheel(layout)`. It uses `wheel()` with the arrangement's value, in
 * pixels along the path of the item at the front, so a page is one
 * swipe on a shelf, a helix or a curve alike.
 */
export function wheelPose(
    layout: PoseLayout,
    options: Omit<WheelOptions, "x" | "y" | "distance"> & {
        listenOn?: ElementOrSelector
    } = {}
): VoidFunction {
    const listener = options.listenOn
        ? resolveElements(options.listenOn)[0]
        : layout.parent
    let stop: VoidFunction | undefined
    let bound: unknown
    let byFocus = false

    function bind() {
        /**
         * An arrangement with a focus value (a sphere) scrolls that, a
         * card per swipe, rather than its own values.
         */
        const focus = (layout.arrangement as any)?.focus
        const value = focus || (layout.values.length === 1 && layout.values[0])
        if (value === bound && !!focus === byFocus) return
        stop?.()
        stop = undefined
        bound = value
        byFocus = !!focus
        if (!value || !listener) return
        stop = wheelValue(listener, {
            ...options,
            x: value,
            distance: focus ? -150 : () => pixelsPerUnit(layout),
        })
    }

    bind()
    const off = layout.on("set", (_n, _p, stopped) =>
        stopped ? cleanup() : bind()
    )
    function cleanup() {
        off()
        stop?.()
        stop = undefined
    }
    return addToScope(cleanup)
}
