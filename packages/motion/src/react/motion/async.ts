import { preloadFeatures } from "../features/registry"
import { createMotionProxy, motionComponent } from "./create"

/**
 * `motion` of motion/react: `motion.<tag>` and `motion.create()`. Drag and
 * layout are fetched the first time a component's props need them;
 * `preloadFeatures()` fetches them ahead of time.
 */
export const motion: any = /* @__PURE__ */ createMotionProxy(motionComponent)

export { preloadFeatures }
