import { createMotionProxy, mComponent } from "./create"

/**
 * `m.<tag>` components (no features of their own; `LazyMotion` provides
 * them) and `m.create(Component)`. Any string key gives a component.
 */
export const m: any = /* @__PURE__ */ createMotionProxy(mComponent)
