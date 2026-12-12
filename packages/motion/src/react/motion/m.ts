import { mComponent } from "./create"

/**
 * `m.<tag>` components (no features of their own; `LazyMotion` provides
 * them) and `m.create(Component)`. Any string key gives a component.
 */
export const m: any = /* @__PURE__ */ new Proxy(
    { create: mComponent },
    {
        get: (target: any, key) =>
            typeof key === "string"
                ? target[key] || (target[key] = mComponent(key))
                : undefined,
    }
)
