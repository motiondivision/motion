/**
 * Pose: place collections by one description of geometry, and move them
 * with drag, wheel and layout animations that follow it.
 *
 * Its `drag`, `wheel` and `animateLayout` take poses. Import them from
 * here when working with poses, and from "motion" for elements, so each
 * carries only what it needs.
 */
export {
    animateLayoutWithPoses as animateLayout,
    animatePose,
    corners,
    curve,
    dragPose as drag,
    hits,
    intersects,
    items,
    plane,
    pointer,
    pose,
    solve,
    sphere,
    trackHits,
    wheelPose as wheel,
} from "framer-motion/dom"
export type {
    Arrangement,
    Grip,
    PlaneOptions,
    Pose,
    PoseHit,
    PoseLayout,
    PointerSample,
    PointerSegment,
    PointerStream,
    Surface,
} from "framer-motion/dom"
