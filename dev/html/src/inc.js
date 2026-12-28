import * as Motion from "framer-motion/dom"
import * as MotionDOM from "motion-dom"

window.MotionDOM = MotionDOM
window.Motion = Motion

/**
 * The pose entry ("motion/pose"): its drag, wheel and animateLayout take
 * poses. Everything else as MotionDOM.
 */
window.MotionPose = {
    ...MotionDOM,
    drag: MotionDOM.dragPose,
    wheel: MotionDOM.wheelPose,
    animateLayout: MotionDOM.animateLayoutWithPoses,
}
