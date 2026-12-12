import type { FeatureBundle } from "../features/definitions"
import type { OnDemandFeatures } from "../features/registry"
import { createMotionComponent, MotionComponentOptions } from "./component"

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
        const create = () =>
            createMotionComponent(Component, options, features, onDemand)
        if (options || typeof Component !== "string") return create()
        let component = cache.get(Component)
        component || cache.set(Component, (component = create()))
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
