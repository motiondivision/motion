import { placePoint, project, type Point2 } from "../pose/math"
import type { PoseLayout } from "../pose/pose"

/**
 * Rendered geometry: where the items of a pose are drawn, computed from
 * their declared poses once per render and shared by everything that
 * asks (points, corners, hits). Nothing but scroll is read from the DOM.
 *
 * Items are followed by element, as `layout.items()` changes indexes.
 */

/**
 * Where a point on an item is placed, in the pose parent's content
 * pixels: the space its slots are measured in, which scrolls with the
 * items. Subtract the parent's scroll for where it's drawn.
 */
function placed(
    layout: PoseLayout,
    index: number,
    u = 0.5,
    v = 0.5,
    x = 0,
    y = 0
): Point2 | null {
    const pose = layout.painted(index)
    if (!pose) return null
    const slot = layout.slot(index)
    return project(
        placePoint(
            pose,
            slot,
            (u - 0.5) * slot.width + x,
            (v - 0.5) * slot.height + y
        ),
        layout.camera()
    )
}

/**
 * The parent's scroll, to move from content pixels to where they're
 * drawn in its padding box.
 */
const scrollOf = ({ parent }: PoseLayout) => ({
    x: parent?.scrollLeft || 0,
    y: parent?.scrollTop || 0,
})

/**
 * Where `[u, v]` (fractions of the item's box, from its top left) on
 * item `index` is drawn, in the pose parent's padding box. `x` and `y`
 * add a pixel offset within the box, for a point on a child of the
 * item. Null when the item is hidden or the point is behind the camera.
 */
export function facePoint(
    layout: PoseLayout,
    index: number,
    u?: number,
    v?: number,
    x?: number,
    y?: number
): Point2 | null {
    const p = placed(layout, index, u, v, x, y)
    const s = scrollOf(layout)
    return p && { x: p.x - s.x, y: p.y - s.y }
}

type Quads = Map<HTMLElement, Float64Array | null>

const cache = new WeakMap<PoseLayout, { version: number; quads: Quads }>()

const unit = [0, 0, 1, 0, 1, 1, 0, 1]

/**
 * The corners of item `index`, in the pose parent's content pixels
 * (see `placed`), as
 * `[x0, y0, ..., x3, y3]`: top left, top right, bottom right, bottom
 * left. Null when it's hidden, transparent or behind the camera. Cached
 * until the layout renders again: don't change the array.
 */
export function quadOf(
    layout: PoseLayout,
    index: number
): Float64Array | null {
    let entry = cache.get(layout)
    if (!entry || entry.version !== layout.version) {
        cache.set(layout, (entry = { version: layout.version, quads: new Map() }))
    }
    const el = layout.elements[index]
    let quad = entry.quads.get(el)
    if (quad === undefined) {
        quad = null
        const pose = layout.painted(index)
        if (pose && pose.opacity !== 0) {
            quad = new Float64Array(8)
            for (let i = 0; i < 8; i += 2) {
                const p = placed(layout, index, unit[i], unit[i + 1])
                if (!p) {
                    quad = null
                    break
                }
                quad[i] = p.x
                quad[i + 1] = p.y
            }
        }
        entry.quads.set(el, quad)
    }
    return quad
}

/**
 * The four corners of item `index` as drawn, including a running
 * transition, in the pose parent's padding box (as `pointer(parent)`
 * reports positions): top left, top right, bottom right, bottom left. Nothing if it's hidden or behind the camera.
 *
 * Computed once per render from the declared poses, so it's cheap to
 * call every frame. Reads only the parent's scroll.
 *
 * @public
 */
export function corners(
    layout: PoseLayout,
    index: number
): Point2[] | undefined {
    const q = quadOf(layout, index)
    if (!q) return
    const s = scrollOf(layout)
    return [0, 2, 4, 6].map((i) => ({ x: q[i] - s.x, y: q[i + 1] - s.y }))
}
