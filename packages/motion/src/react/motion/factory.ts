import type { FeatureBundle } from "../features/definitions"
import type { OnDemandFeatures } from "../features/registry"
import type { CreateMotionComponent, MotionProxy } from "../types"
import { warnOnce } from "../../utils/errors"
import { createMotionComponent, MotionComponentOptions } from "./component"

/**
 * A `motion.create()`: creates motion components with `features` (and the
 * features fetched on demand, with `onDemand`). Components for a tag
 * name without options are cached, so `motion.div === motion.div`.
 */
export const createFactory = (
    features?: FeatureBundle,
    onDemand?: OnDemandFeatures
): CreateMotionComponent => {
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
 * the component for that tag, `create` is the factory itself. Calling it,
 * `motion(Component)`, is the deprecated form of `create`.
 */
export const createMotionProxy = (
    factory: CreateMotionComponent
): MotionProxy =>
    new Proxy(
        (Component: any, options?: MotionComponentOptions) => {
            process.env.NODE_ENV !== "production" &&
                warnOnce(
                    false,
                    "motion() is deprecated. Use motion.create() instead."
                )
            return factory(Component, options)
        },
        {
            get: (_, key) =>
                typeof key === "string"
                    ? key === "create"
                        ? factory
                        : factory(key)
                    : undefined,
        }
    ) as MotionProxy
