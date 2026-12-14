import { useEffect } from "react"
import { animateMini } from "../../animation/mini/animate"
import type { AnimationPlaybackControlsWithThen } from "../../animation/types"
import { useConstant } from "../utils/use-constant"

export interface MiniAnimationScope<T = any> {
    readonly current: T
    animations: AnimationPlaybackControlsWithThen[]
}

/**
 * A scope ref and a mini (WAAPI only) `animate` whose selectors match
 * inside the scope. Animations still running on unmount are stopped.
 */
export const useAnimateMini = <T extends Element = any>(): [
    MiniAnimationScope<T>,
    typeof animateMini
] => {
    const scope = useConstant<MiniAnimationScope<T>>(() => ({
        current: null as any,
        animations: [],
    }))

    const animate = useConstant(
        (): typeof animateMini => (target, keyframes, options) => {
            const animation = animateMini(target, keyframes, options, scope)
            const { animations } = scope
            animations.push(animation)
            animation.finished.then(() =>
                animations.splice(animations.indexOf(animation) >>> 0, 1)
            )
            return animation
        }
    )

    useEffect(
        () => () => {
            scope.animations.forEach((animation) => animation.stop())
            scope.animations.length = 0
        },
        []
    )

    return [scope, animate]
}
