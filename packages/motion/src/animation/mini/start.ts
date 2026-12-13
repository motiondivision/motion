import { type NativeAnimationOptions, WaapiAnimation } from "../waapi/native"
import { readStyle } from "../waapi/style"
import type { WaapiItem } from "../waapi/wrapper"

export type Scope = Element | Document | { current?: Element | null } | null

/**
 * The animation each element's values currently play, so a new animation
 * of the same value replaces it.
 */
const running = /* @__PURE__ */ new WeakMap<
    Element,
    Record<string, WaapiItem>
>()

/**
 * Properties whose numbers need no unit: CSS variables, opacities, order,
 * orphans, widows, z-index, zoom, font weight, line height, flex and its
 * grow/shrink, scale, aspect ratio, column count and grid lines.
 */
const unitless =
    /^(--|op|or|z|fontW|lin|flex($|G|S)|scale|fillO|strokeO|stopO|floodO|asp|columnC|grid[RC]|wido)/

/**
 * WAAPI-ready keyframes for one value: numbers get `px` where the property
 * needs a unit, `null` keyframes repeat the one before, and a missing or
 * `null` first keyframe is the current value (`current()`, by default the
 * computed style).
 */
export const resolveMiniKeyframes = (
    element: Element,
    name: string,
    value: any,
    current = () => readStyle(element, name)
) => {
    const input: any[] = Array.isArray(value) ? value : [value]
    const keyframes: any[] = []
    for (let i = 0; i < input.length; i++) {
        const v = input[i]
        keyframes.push(
            v === null
                ? i
                    ? keyframes[i - 1]
                    : current()
                : typeof v === "number" && !unitless.test(name)
                ? v + "px"
                : v
        )
    }
    if (keyframes.length < 2) keyframes.unshift(current())
    return keyframes
}

/**
 * Starts every animation after all keyframes are read. Each value replaces
 * the animation already playing it, which never plays again.
 */
export const startMiniAnimations = (pending: NativeAnimationOptions[]) => {
    const animation = new WaapiAnimation(pending)
    for (const item of animation.items_) {
        const { element, name } = item.options_
        let values = running.get(element)
        values || running.set(element, (values = {}))
        const previous = values[name]
        if (previous) {
            previous.isDone_ = previous.isStopped_ = true
            previous.animation_.onfinish = null
            previous.animation_.cancel()
        }
        values[name] = item
    }
    return animation
}
