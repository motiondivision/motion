import { domMax } from "../features/bundles"
import { createFactory, createMotionProxy } from "./factory"

/**
 * `motion` of motion/react-sync: components with every feature but pinch
 * bundled, so nothing is fetched.
 */
export const motion: any = /* @__PURE__ */ createMotionProxy(
    /* @__PURE__ */ createFactory(domMax)
)

/** Every feature is already here. */
export const preloadFeatures = (): Promise<void> => Promise.resolve()
