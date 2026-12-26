import {
    animateVisualElement,
    setTarget,
    type AnimationDefinition,
    type LegacyAnimationControls,
    type VisualElement,
} from "motion-dom"
import { invariant } from "motion-utils"

type Driver = {
    animateVisualElement: typeof animateVisualElement
    setTarget: typeof setTarget
}

function stopAnimation(visualElement: VisualElement) {
    visualElement.values.forEach((value) => value.stop())
}

function setVariants(
    visualElement: VisualElement,
    variantLabels: string[],
    setTarget: Driver["setTarget"]
) {
    const reversedLabels = [...variantLabels].reverse()

    reversedLabels.forEach((key) => {
        const variant = visualElement.getVariant(key)
        variant && setTarget(visualElement, variant)

        if (visualElement.variantChildren) {
            visualElement.variantChildren.forEach((child) => {
                setVariants(child, variantLabels, setTarget)
            })
        }
    })
}

function setValues(
    visualElement: VisualElement,
    definition: AnimationDefinition,
    setTarget: Driver["setTarget"]
) {
    if (Array.isArray(definition)) {
        return setVariants(visualElement, definition, setTarget)
    } else if (typeof definition === "string") {
        return setVariants(visualElement, [definition], setTarget)
    } else {
        setTarget(visualElement, definition)
    }
}

/**
 * @public
 */
export function animationControls(): LegacyAnimationControls {
    // Standalone controls also support manual subscribers without a feature.
    return createAnimationControls({ animateVisualElement, setTarget })
}

export function createAnimationControls(
    driver?: Driver
): LegacyAnimationControls {
    /**
     * Track whether the host component has mounted.
     */
    let hasMounted = false

    /**
     * A collection of linked component animation controls.
     */
    const subscribers = new Set<VisualElement>()

    const controls: LegacyAnimationControls = {
        subscribe(visualElement) {
            process.env.NODE_ENV !== "production" &&
                invariant(
                    !!driver || !!visualElement.animationState,
                    "Controls from motion/react-m require the animation feature. For manual subscribers use motion/react."
                )
            subscribers.add(visualElement)
            return () => void subscribers.delete(visualElement)
        },

        start(definition, transitionOverride) {
            process.env.NODE_ENV !== "production" &&
                invariant(
                    hasMounted,
                    "controls.start() should only be called after a component has mounted. Consider calling within a useEffect hook."
                )

            const animations: Array<Promise<any>> = []
            subscribers.forEach((visualElement) => {
                const engine = driver || visualElement.animationState!
                animations.push(
                    engine.animateVisualElement(visualElement, definition, {
                        transitionOverride,
                    })
                )
            })

            return Promise.all(animations)
        },

        set(definition) {
            process.env.NODE_ENV !== "production" &&
                invariant(
                    hasMounted,
                    "controls.set() should only be called after a component has mounted. Consider calling within a useEffect hook."
                )

            subscribers.forEach((visualElement) => {
                const engine = driver || visualElement.animationState!
                setValues(visualElement, definition, engine.setTarget)
            })
        },

        stop() {
            subscribers.forEach((visualElement) => {
                stopAnimation(visualElement)
            })
        },

        mount() {
            hasMounted = true

            return () => {
                hasMounted = false
                controls.stop()
            }
        },
    }

    return controls
}
