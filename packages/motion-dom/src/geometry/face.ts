import { placePoint, project, type Point2 } from "../pose/math"
import type { PoseLayout } from "../pose/pose"

/**
 * Where `[u, v]` (fractions of the item's box, from its top left) on
 * item `index` of a pose is shown, in the pose parent's pixels. Declared
 * geometry only: the live pose, the item's slot and the parent's
 * camera. Nothing is read from the DOM. Null when the item is hidden or
 * the point is behind the camera.
 *
 * `x` and `y` add a pixel offset within the box, for a point on a child
 * of the item.
 */
export function facePoint(
    layout: PoseLayout,
    index: number,
    u = 0.5,
    v = 0.5,
    x = 0,
    y = 0
): Point2 | null {
    const pose = layout.shown(index)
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
