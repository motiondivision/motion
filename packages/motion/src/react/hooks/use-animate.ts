import { useContext, useEffect } from "react"
import { animate } from "../../animation/animate/index"
import type { AnimationPlaybackControlsWithThen } from "../../animation/types"
import { MotionGlobalConfig } from "../../config"
import { transformProps } from "../../render/transform-props"
import { getActiveScope, runInScope } from "../../scope/current"
import { MotionConfigContext } from "../context/MotionConfigContext"
import { useConstant } from "../utils/use-constant"
import { prefersReducedMotion } from "./use-reduced-motion"

export interface AnimationScope<T = any> {
    current: T | null
    /** The animations started through the scope that haven't finished. */
    animations: AnimationPlaybackControlsWithThen[]
}

/**
 * A scope ref and an `animate` whose selectors match inside the scope's
 * element. `MotionConfig`'s `reducedMotion` and `skipAnimations` apply to
 * what it starts, and every animation it started is stopped on unmount.
 */
export const useAnimate = <T extends Element = any>(): [
    AnimationScope<T>,
    typeof animate
] => {
    const config = useContext(MotionConfigContext)
    const state = useConstant(() => {
        const scope: AnimationScope<T> = { current: null, animations: [] }
        const stops = new Set<VoidFunction>()

        const scopedAnimate = (
            subject: any,
            keyframes?: any,
            options?: any
        ) => {
            const outer: any = getActiveScope()
            const { reducedMotion, skipAnimations } = state.config_
            const reduce =
                options?.reduceMotion ??
                outer?.transition?.reduceMotion ??
                (reducedMotion === "always" ||
                    (reducedMotion === "user" && prefersReducedMotion()))
            const isSequence =
                Array.isArray(subject) && subject.some(Array.isArray)

            /**
             * Reduced motion makes transforms instant. A scope's own
             * transition still wins over `MotionConfig`.
             */
            if (reduce && !isSequence && typeof keyframes === "object") {
                options = { ...options }
                for (const key in keyframes) {
                    transformProps.has(key) && (options[key] = { type: false })
                }
            }

            const prevSkip = MotionGlobalConfig.skipAnimations
            MotionGlobalConfig.skipAnimations = prevSkip || !!skipAnimations
            let animation: AnimationPlaybackControlsWithThen
            try {
                animation = runInScope(
                    {
                        root: scope.current || outer?.root,
                        transition: reduce
                            ? { reduceMotion: true, ...outer?.transition }
                            : outer?.transition,
                        track_: outer?.track_,
                        add: (cleanup: VoidFunction) => outer?.add(cleanup),
                        delete: (cleanup: VoidFunction) =>
                            outer?.delete(cleanup),
                    } as any,
                    () => animate(subject, keyframes, options)
                )
            } finally {
                MotionGlobalConfig.skipAnimations = prevSkip
            }

            const { animations } = scope
            animations.push(animation)
            stops.add(() => animation.stop())
            animation.finished.then(() => {
                const index = animations.indexOf(animation)
                index > -1 && animations.splice(index, 1)
            })
            return animation
        }

        return {
            config_: config,
            scope_: scope,
            animate_: scopedAnimate as typeof animate,
            stop_: () => {
                stops.forEach((stop) => stop())
                stops.clear()
                scope.animations.length = 0
            },
        }
    })
    state.config_ = config

    useEffect(() => state.stop_, [])

    return [state.scope_, state.animate_]
}
