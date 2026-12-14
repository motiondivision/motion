import { useContext } from "react"
import type { SpringOptions, ValueTransition } from "../../animation/types"
import {
    attachFollow,
    attachSpring,
    type FollowValueOptions,
} from "../../value/follow"
import { isMotionValue, motionValue, type MotionValue } from "../../value/index"
import { MotionConfigContext } from "../context/MotionConfigContext"
import { useConstant } from "../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

type Source<V> = V | MotionValue<V>

/**
 * Number and string sources give a `MotionValue<number>` or
 * `MotionValue<string>` (not one of a literal type).
 */
export interface UseFollow<Options> {
    (source: MotionValue<string>, options?: Options): MotionValue<string>
    (source: string, options?: Options): MotionValue<string>
    (source: MotionValue<number>, options?: Options): MotionValue<number>
    (source: number, options?: Options): MotionValue<number>
}

const createUseFollow =
    (attach: typeof attachSpring) =>
    <V extends string | number>(
        source: Source<V>,
        options: FollowValueOptions = {}
    ): MotionValue<V> => {
        const { isStatic } = useContext(MotionConfigContext)
        const value = useConstant(() =>
            motionValue<V>(isMotionValue(source) ? source.get() : source)
        )
        /**
         * One attachment per source motion value (a plain source is only
         * the first value). New options apply to the next spring started,
         * and don't stop the running one.
         */
        const latest = useConstant((): FollowValueOptions => ({}))
        const tracked = isMotionValue(source) && source

        useIsomorphicLayoutEffect(() => {
            for (const key in latest) delete (latest as any)[key]
            Object.assign(latest, options)
        })

        useIsomorphicLayoutEffect(
            () =>
                // Static: follow the source without animating.
                isStatic
                    ? tracked
                        ? tracked.on("change", (v) => value.set(v))
                        : undefined
                    : attach(value, source, latest),
            // eslint-disable-next-line react-hooks/exhaustive-deps
            [tracked, isStatic]
        )

        return value
    }

/**
 * A motion value that springs to every value it's set to, or (given a
 * motion value) to that value whenever it changes. Each new target
 * continues from the current position and velocity.
 */
export const useSpring: UseFollow<
    SpringOptions & { skipInitialAnimation?: boolean }
> = /* @__PURE__ */ createUseFollow(attachSpring)

/**
 * A motion value that animates to every value it's set to, or to `source`
 * whenever it changes, with the transition in `options` (default: a
 * spring).
 */
export const useFollowValue: UseFollow<
    ValueTransition & { skipInitialAnimation?: boolean }
> = /* @__PURE__ */ createUseFollow(attachFollow)
