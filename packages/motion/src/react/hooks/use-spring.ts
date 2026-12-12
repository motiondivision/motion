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

        useIsomorphicLayoutEffect(
            () =>
                // Static: follow the source without animating.
                isStatic
                    ? isMotionValue(source)
                        ? source.on("change", (v) => value.set(v))
                        : undefined
                    : attach(value, source, options),
            // eslint-disable-next-line react-hooks/exhaustive-deps
            [value, source, JSON.stringify(options)]
        )

        return value
    }

/**
 * A motion value that springs to every value it's set to, or (given a
 * motion value) to that value whenever it changes. Each new target
 * continues from the current position and velocity.
 */
export const useSpring: <V extends string | number>(
    source: Source<V>,
    options?: SpringOptions & { skipInitialAnimation?: boolean }
) => MotionValue<V> = /* @__PURE__ */ createUseFollow(attachSpring)

/**
 * A motion value that animates to every value it's set to, or to `source`
 * whenever it changes, with the transition in `options` (default: a
 * spring).
 */
export const useFollowValue: <V extends string | number>(
    source: Source<V>,
    options?: ValueTransition & { skipInitialAnimation?: boolean }
) => MotionValue<V> = /* @__PURE__ */ createUseFollow(attachFollow)
