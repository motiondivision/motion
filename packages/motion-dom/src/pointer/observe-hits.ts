import { cancelFrame, frame } from "../frameloop"
import { localPoint } from "../pose/local"
import { placePoint, project, type Point2 } from "../pose/math"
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

/**
 * The four corners of item `index` as shown now, including a running
 * transition, in the pose parent's pixels: top left, top right, bottom
 * right, bottom left. Nothing if it's hidden or behind the camera.
 *
 * Reads only the pose, so it's cheap to call every frame.
 *
 * @public
 */
export function corners(
    layout: PoseLayout,
    index: number
): Point2[] | undefined {
    const shown = layout.shown(index)
    if (!shown || shown.opacity === 0) return
    const slot = layout.slot(index)
    const camera = layout.camera()
    const w = slot.width / 2
    const h = slot.height / 2
    const points: Point2[] = []
    for (const [u, v] of [
        [-w, -h],
        [w, -h],
        [w, h],
        [-w, h],
    ]) {
        const p = project(placePoint(shown, slot, u, v), camera)
        if (!p) return
        points.push(p)
    }
    return points
}

function write(layout: PoseLayout, index: number, out: Float64Array) {
    const points = corners(layout, index)
    if (!points) return false
    for (let i = 0; i < 4; i++) {
        out[i * 2] = points[i].x
        out[i * 2 + 1] = points[i].y
    }
    return true
}

interface Target {
    previous: Float64Array
    current: Float64Array
    valid: boolean
}

interface CheckOptions {
    press?: boolean
    moving?: boolean
    startTime?: number
}

/**
 * A detector of entries into the items of a pose, for consecutive
 * movements of one pointer. Remembers each item's corners from the last
 * movement, so a movement that continues it also catches items moving
 * through the pointer.
 */
function detector(layout: PoseLayout, element?: HTMLElement) {
    const targets: Target[] = layout.elements.map(() => ({
        previous: new Float64Array(8),
        current: new Float64Array(8),
        valid: false,
    }))
    const entries = sweep()
    let last: PointerSample | undefined

    /**
     * Samples are in the stream element's pixels. Detection is in the
     * pose parent's, so convert unless they're the same element.
     */
    const local =
        element === layout.parent ? undefined : localPoint(layout.parent)

    return {
        stop: () => local?.stop(),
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

            let a: Point2 = from
            let b: Point2 = to
            if (local) {
                const convert = local.measure()
                a = convert({ x: from.clientX, y: from.clientY })
                b = convert({ x: to.clientX, y: to.clientY })
            }

            const found: Omit<PoseHit, "cause">[] = []
            for (let index = 0; index < targets.length; index++) {
                const target = targets[index]
                const { previous, current } = target
                const start = continuous && target.valid ? previous : current
                target.valid = write(layout, index, current)
                if (target.valid) {
                    for (const fraction of entries(
                        start,
                        current,
                        a,
                        b,
                        press
                    )) {
                        found.push({
                            element: layout.elements[index],
                            index,
                            fraction,
                            time: startTime + (to.time - startTime) * fraction,
                            x: a.x + (b.x - a.x) * fraction,
                            y: a.y + (b.y - a.y) * fraction,
                            clientX:
                                from.clientX +
                                (to.clientX - from.clientX) * fraction,
                            clientY:
                                from.clientY +
                                (to.clientY - from.clientY) * fraction,
                        })
                    }
                }
                /**
                 * Swap, so `previous` holds this movement's corners.
                 */
                target.previous = current
                target.current = previous
            }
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
    query.stop = source.stop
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
    callback: (hit: PoseHit) => void
): VoidFunction {
    const source = detector(layout, stream.element)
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
     * After the pose renders, test the held pointer against where the
     * items moved. Nothing runs while both are still.
     */
    const moved = ({
        timestamp,
        delta,
    }: {
        timestamp: number
        delta: number
    }) => {
        if (!stream.pressed || !latest) return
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
        stream.on("start", (p) => check(p, p, "press")),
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
        layout.on("render", () => {
            if (stream.pressed) frame.postRender(moved)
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
        source.stop()
    }

    return addToScope(stop)
}
