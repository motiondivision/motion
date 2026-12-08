import {
    getTypeCustom,
    resolveVariant,
} from "../../render/utils/resolve-dynamic-variants"
import { calcChildStagger, getChildOrder } from "../utils/calc-child-stagger"
import type { VisualElementAnimationOptions } from "./types"
import { animateTarget } from "./visual-element-target"
import type { VisualElement } from "../../render/VisualElement"

export function animateVariant(
    visualElement: VisualElement,
    variant: string,
    options: VisualElementAnimationOptions = {}
): Promise<any> {
    const resolved = resolveVariant(
        visualElement,
        variant,
        getTypeCustom(visualElement, options.type)
    )

    const transition =
        options.transitionOverride ||
        (resolved?.transition ?? (visualElement.getDefaultTransition() || {}))

    const getAnimation = () =>
        Promise.all(
            resolved ? animateTarget(visualElement, resolved, options) : []
        )

    const getChildAnimations = (delay = 0) => {
        const { variantChildren } = visualElement
        const {
            delayChildren = 0,
            staggerChildren,
            staggerDirection,
        } = transition
        const animations: Promise<any>[] = []

        /**
         * The children's document order, sorted once for all of them, and
         * only if a delay depends on it.
         */
        const order =
            variantChildren &&
            (typeof delayChildren === "function" || staggerChildren) &&
            getChildOrder(variantChildren)

        /**
         * Their elements, in the same order, for a delayChildren function
         * such as stagger() that reads their layout.
         */
        const targets = order && order.map((child) => child.current)

        variantChildren?.forEach((child) => {
            child.notify("AnimationStart", variant)
            animations.push(
                animateVariant(child, variant, {
                    ...options,
                    delay:
                        delay +
                        (typeof delayChildren === "function"
                            ? 0
                            : delayChildren) +
                        calcChildStagger(
                            variantChildren,
                            child,
                            delayChildren,
                            staggerChildren,
                            staggerDirection,
                            order || undefined,
                            targets || undefined
                        ),
                }).then(() => child.notify("AnimationComplete", variant))
            )
        })

        return Promise.all(animations)
    }

    /**
     * when: "beforeChildren" | "afterChildren" runs this element's animation
     * and its children's in sequence.
     */
    const { when } = transition

    return when
        ? when === "beforeChildren"
            ? getAnimation().then(() => getChildAnimations())
            : getChildAnimations().then(getAnimation)
        : Promise.all([getAnimation(), getChildAnimations(options.delay)])
}
