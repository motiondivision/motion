import { inertia } from "../generators/inertia"
import { spring } from "../generators/spring"
import { GeneratorFactory, ValueAnimationTransition } from "../types"

const transitionTypeMap: { [key: string]: GeneratorFactory } = {
    decay: inertia,
    inertia,
    spring,
}

export function replaceTransitionType(
    transition: ValueAnimationTransition,
    tween: GeneratorFactory
) {
    const { type } = transition
    if (typeof type === "string") {
        transition.type =
            type === "tween" || type === "keyframes"
                ? tween
                : transitionTypeMap[type]
    }
}
