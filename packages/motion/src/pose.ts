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
    curve,
    dragPose as drag,
    items,
    plane,
    pose,
    solve,
    sphere,
    wheelPose as wheel,
} from "framer-motion/dom"
export type {
    Arrangement,
    Grip,
    PlaneOptions,
    Pose,
    PoseLayout,
    Surface,
} from "framer-motion/dom"
