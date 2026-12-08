import {
    startValueAnimation,
    type MultiValueRef,
} from "../animation/animate/multi-value"
import type {
    AnimationPlaybackControls,
    AnyResolvedKeyframe,
} from "../animation/types"
import { getValueTransition } from "../animation/utils/get-value-transition"
import { readStyleValue } from "../effects/style"
import { setStyle } from "../effects/style/output"
import type { MotionNode } from "../node/MotionNode"

/**
 * The styles animateLayout() animates by default. They interpolate and
 * don't change layout, so animating them can't move the boxes the
 * projection measured. Each frame of them repaints the element, except
 * opacity and filter, which can run on the compositor. Border radius and
 * transform are the projection's own, and box-shadow is scale-corrected
 * by it while the box animates.
 */
export const defaultLayoutStyles = [
    "opacity",
    "backgroundColor",
    "color",
    "borderColor",
    "boxShadow",
    "filter",
]

export type StyleValues = Record<string, AnyResolvedKeyframe>

/**
 * The styles animateLayout() is animating on each element, with the
 * inline value each goes back to when it's done.
 */
const animating = new WeakMap<HTMLElement, Record<string, string>>()

const readInline = (element: HTMLElement, key: string): string =>
    (element.style as any)[key] ?? element.style.getPropertyValue(key)

/**
 * Computed styles are strings, and a number, like opacity's, animates as one.
 */
const readStyle = (element: HTMLElement, key: string) => {
    const value = readStyleValue(element, key)
    const number = +value
    return number === number ? number : value
}

/**
 * The opacity of an element with a layoutId is its crossfade's, which the
 * projection writes.
 */
export function readStyles(element: HTMLElement, keys: string[]) {
    const values: StyleValues = {}
    const isShared = element.hasAttribute("data-layout-id")
    for (const key of keys) {
        if (!isShared || key !== "opacity") {
            values[key] = readStyle(element, key)
        }
    }
    return values
}

/**
 * Animate the styles in `keys` that changed from `from`, on the values of
 * the element's node. A value something else animates on the node, like
 * a motion component's, is left to it.
 */
export function animateStyles(
    element: HTMLElement,
    node: MotionNode,
    from: StyleValues,
    transition: any,
    ref: MultiValueRef,
    animations: AnimationPlaybackControls[]
) {
    let owned = animating.get(element)
    owned || animating.set(element, (owned = {}))

    /**
     * The styles follow the layout's transition, and a style's own
     * transition (e.g. `color: { duration: 0.2 }`) overrides it. Callbacks
     * are the layout animation's to call.
     */
    const { onUpdate, onComplete, onPlay, ...layoutTransition } =
        getValueTransition(transition, "layout")
    transition = { ...transition, default: layoutTransition }

    for (const key in from) {
        /**
         * Hand an interrupted animation's style back to the element first,
         * so what updateDom changed it to can be read.
         */
        if (key in owned) {
            node.getValue(key)?.stop()
            node.removeValue(key)
            setStyle(element, key, owned[key])
        } else if (node.getValue(key)) {
            continue
        }

        const origin = from[key]
        const target = readStyle(element, key)
        if (origin === target) {
            delete owned[key]
            continue
        }

        const restore = (owned[key] = readInline(element, key))
        setStyle(element, key, origin)

        const value = node.getValue(key, origin)
        value.run(
            startValueAnimation(
                ref,
                key,
                value,
                [origin, target],
                transition,
                node
            )
        )
        const animation = value.animation as any as AnimationPlaybackControls

        /**
         * Once done, unless another animateLayout() took the style over,
         * the stylesheet (or the inline style updateDom set) takes over.
         * A value that couldn't interpolate was set straight to its target
         * without an animation.
         */
        animation && animations.push(animation)
        ;(animation ? animation.finished : Promise.resolve()).then(() => {
            if (node.values.get(key) !== value) return
            node.removeValue(key)
            setStyle(element, key, restore)
            delete owned![key]
        })
    }
}
