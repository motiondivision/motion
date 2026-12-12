import { AnimationFeature, ExitFeature } from "../animation/feature"
import { anyProp, MotionFeatureDefinition } from "./definitions"

/**
 * The animation states (`animate`, gestures' `while-` props, `exit`),
 * variants and animation controls.
 */
export const animation: MotionFeatureDefinition = {
    isEnabled: /* @__PURE__ */ anyProp(
        "animate variants exit whileHover whileTap whileFocus whileDrag whileInView whilePinch"
    ),
    Feature: AnimationFeature,
}

/** Exit animations inside `AnimatePresence`. */
export const exit: MotionFeatureDefinition = {
    isEnabled: /* @__PURE__ */ anyProp("exit"),
    Feature: ExitFeature,
}
