import { domAnimation } from "../features/dom-animation"
import type { FeatureBundle } from "../features/definitions"
import { onDemandFeatures, OnDemandFeatures } from "../features/registry"
import { createMotionComponent, MotionComponentOptions } from "./component"

export type { MotionComponentOptions }

/**
 * A `motion.create()`: creates motion components with `features` (and the
 * features fetched on demand, with `onDemand`). Components for a tag
 * name without options are cached, so `motion.div === motion.div`.
 */
export const createFactory = (
    features?: FeatureBundle,
    onDemand?: OnDemandFeatures
) => {
    const cache = new Map<string, any>()
    return (Component: any, options?: MotionComponentOptions) => {
        if (options || typeof Component !== "string") {
            return createMotionComponent(Component, options, features, onDemand)
        }
        let component = cache.get(Component)
        if (!component) {
            component = createMotionComponent(
                Component,
                options,
                features,
                onDemand
            )
            cache.set(Component, component)
        }
        return component
    }
}

/**
 * An object of motion components made by `factory`: any string key gives
 * the component for that tag, `create` is the factory itself.
 */
export const createMotionProxy = (
    factory: (Component: any, options?: MotionComponentOptions) => any
): any =>
    new Proxy(
        { create: factory },
        {
            get: (target: any, key) =>
                typeof key === "string"
                    ? target[key] || factory(key)
                    : undefined,
        }
    )

/**
 * `motion.create()` of motion/react (and motion/react-client): components
 * with the animation and gesture features, which fetch drag and layout when
 * their props need them.
 */
export const motionComponent = /* @__PURE__ */ createFactory(
    domAnimation,
    onDemandFeatures
)

/** `m.create()`: components with no features of their own. */
export const mComponent = /* @__PURE__ */ createFactory()
