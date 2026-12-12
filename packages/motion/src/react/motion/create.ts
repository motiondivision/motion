import { domAnimation } from "../features/dom-animation"
import { onDemandFeatures } from "../features/registry"
import { createFactory } from "./factory"

export type { MotionComponentOptions } from "./component"
export { createFactory, createMotionProxy } from "./factory"
export { mComponent } from "./m"

/**
 * `motion.create()` of motion/react (and motion/react-client): components
 * with the animation and gesture features, which fetch drag and layout when
 * their props need them.
 */
export const motionComponent = /* @__PURE__ */ createFactory(
    domAnimation,
    onDemandFeatures
)
