import { cancelFrame, frame } from "../frameloop"
import { localPoint } from "../geometry/plane"
import { quadOf } from "../geometry/rendered"
import type { Point2 } from "../pose/math"
import type { PoseLayout } from "../pose/pose"
import { addToScope } from "../scope/active"
import { sweep } from "./hits"
import type { PointerSample, PointerSegment, PointerStream } from "./pointer"

/**
 * A pointer entering an item of a pose.
 *
 * @public
 */
export interface PoseHit {
    element: HTMLElement
    index: number
    /**
     * How far through the movement the entry happened, from 0 to 1.
     */
    fraction: number
    /**
     * When the entry happened, interpolated within the movement.
     */
    time: number
    /**
     * Where, in the pose parent's pixels and in the viewport.
     */
    x: number
    y: number
    clientX: number
    clientY: number
    /**
     * - `"press"`: the press started on the item.
     * - `"pointer"`: the pointer moved into it.
     * - `"layout"`: the item moved under a held pointer.
     */
    cause: "press" | "pointer" | "layout"
}

interface CheckOptions {
    press?: boolean
    moving?: boolean
    startTime?: number
}

/**
 * A detector of entries into the items of a pose, for consecutive
 * movements of one pointer. Remembers each item's corners, and where
 * the pointer was in the parent, from the last movement, so a movement
 * that continues it also catches items, or the parent, moving through
 * the pointer.
 *
 * Corners come from the shared rendered geometry: each item's are
 * computed once per render, however many segments are tested. Items
 * are followed by element, so ones `layout.items()` adds are tested too.
 */
function detector(layout: PoseLayout) {
    let quads = new Map<HTMLElement, Float64Array>()
    let next = new Map<HTMLElement, Float64Array>()
    const entries = sweep()
    let last: PointerSample | undefined
    let lastPoint: Point2 | undefined

    /**
     * Samples are converted from their viewport position into the pose
     * parent's content pixels (adding its scroll), measured once per
     * task: one event's coalesced samples share it.
     */
    let local: ReturnType<typeof localPoint> | undefined
    let convert: ((p: Point2) => Point2) | undefined
    const measure = () => {
        if (!convert) {
            /**
             * An empty pose has a parent once `items()` adds to it.
             */
            const { parent } = layout
            if (!parent) return
            if (local?.element !== parent) local = localPoint(parent)
            const toBox = local.measure()
            const x = parent.scrollLeft
            const y = parent.scrollTop
            /**
             * Corners are kept in content pixels, which scroll with the
             * items.
             */
            convert = (p) => {
                const q = toBox(p)
                return { x: q.x + x, y: q.y + y }
            }
            queueMicrotask(() => (convert = undefined))
        }
        return convert
    }

    return {
        hits(
            { from, to }: PointerSegment,
            { press, moving = true, startTime = from.time }: CheckOptions = {}
        ): Omit<PoseHit, "cause">[] {
            const continuous =
                moving &&
                !press &&
                last &&
                last.time === from.time &&
                last.clientX === from.clientX &&
                last.clientY === from.clientY &&
                last.pointerId === from.pointerId
            last = to

            const toLocal = measure()
            if (!toLocal) return []
            const a =
                (continuous && lastPoint) ||
                toLocal({ x: from.clientX, y: from.clientY })
            const b = toLocal({ x: to.clientX, y: to.clientY })
            lastPoint = b

            const minX = Math.min(a.x, b.x)
            const maxX = Math.max(a.x, b.x)
            const minY = Math.min(a.y, b.y)
            const maxY = Math.max(a.y, b.y)

            const found: Omit<PoseHit, "cause">[] = []
            const { elements } = layout
            for (let index = 0; index < elements.length; index++) {
                const element = elements[index]
                const current = quadOf(layout, index)
                if (!current) continue
                next.set(element, current)
                const start = (continuous && quads.get(element)) || current

                /**
                 * Skip items whose corners, at both ends of the step,
                 * are all to one side of the movement.
                 */
                let left = Infinity,
                    right = -Infinity,
                    top = Infinity,
                    bottom = -Infinity
                for (let i = 0; i < 8; i += 2) {
                    left = Math.min(left, start[i], current[i])
                    right = Math.max(right, start[i], current[i])
                    top = Math.min(top, start[i + 1], current[i + 1])
                    bottom = Math.max(bottom, start[i + 1], current[i + 1])
                }
                if (left > maxX || right < minX || top > maxY || bottom < minY)
                    continue

                for (const fraction of entries(start, current, a, b, press)) {
                    found.push({
                        element,
                        index,
                        fraction,
                        time: startTime + (to.time - startTime) * fraction,
                        x: a.x + (b.x - a.x) * fraction,
                        y: a.y + (b.y - a.y) * fraction,
                        clientX: from.clientX + (to.clientX - from.clientX) * fraction,
                        clientY: from.clientY + (to.clientY - from.clientY) * fraction,
                    })
                }
            }
            /**
             * Swap, so `quads` holds this movement's corners, and items
             * that left are forgotten.
             */
            ;[quads, next] = [next, quads]
            next.clear()
            return found.sort((a, b) => a.fraction - b.fraction)
        },
    }
}

/**
 * Query entries into a pose's items for movements you supply, like a
 * recorded stroke. Pass consecutive segments of one pointer in order.
 *
 * ```javascript
 * const query = trackHits(layout)
 * for (const segment of recording) strike(query(segment))
 * ```
 *
 * @public
 */
export function trackHits(layout: PoseLayout) {
    const source = detector(layout)
    const query = (segment: PointerSegment) =>
        source.hits(segment).map((hit) => ({
            ...hit,
            cause: "pointer" as const,
        }))
    query.stop = () => {}
    return query
}

/**
 * Report a pointer stream's entries into a pose's items. Use it as
 * `layout.on("hit", stream, callback)`.
 *
 * Hovering, the pointer's movements are tested against the items where
 * they are. Pressed, the items' movements count too: when the pose
 * renders, the held pointer is tested against where the items moved.
 */
export function observeHits(
    layout: PoseLayout,
    stream: PointerStream,
    callback: (hit: PoseHit) => void,
    onStop?: VoidFunction
): VoidFunction {
    const source = detector(layout)
    let latest: PointerSample | undefined
    let stopped = false

    function check(
        from: PointerSample,
        to: PointerSample,
        cause: PoseHit["cause"],
        startTime?: number
    ) {
        latest = to
        for (const hit of source.hits(
            { from, to },
            { press: cause === "press", moving: !!stream.pressed, startTime }
        )) {
            if (stopped) break
            callback({ ...hit, cause })
        }
    }

    /**
     * Each frame of a press, after the frame's writes, test the held
     * pointer against where the items, and the parent, moved.
     */
    const moved = ({
        timestamp,
        delta,
    }: {
        timestamp: number
        delta: number
    }) => {
        if (!stream.pressed || !latest) return cancelFrame(moved)
        const time = Math.max(timestamp, latest.time)
        /**
         * The pointer may have been still for seconds, but the items
         * only crossed it during this frame.
         */
        check(
            latest,
            { ...latest, time },
            "layout",
            Math.max(latest.time, time - delta)
        )
    }

    const offs = [
        stream.on("start", (p) => {
            check(p, p, "press")
            frame.postRender(moved, true)
        }),
        stream.on("segment", ({ from, to }) => {
            /**
             * A frame may have tested this position since the sample,
             * moving the clock on.
             */
            if (stream.pressed && latest) {
                from = latest
                if (to.time < from.time) to = { ...to, time: from.time }
            }
            check(from, to, "pointer")
        }),
        stream.on("stop", () => stop()),
        layout.on("set", (_next, _previous, isStopped) => {
            if (isStopped) stop()
        }),
    ]

    function stop() {
        if (stopped) return
        stopped = true
        cancelFrame(moved)
        offs.forEach((off) => off())
        onStop?.()
    }

    return addToScope(stop)
}
