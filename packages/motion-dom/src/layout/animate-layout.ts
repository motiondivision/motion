import { activeScope, addBuilderToScope } from "../scope/active"
import type { ElementOrSelector } from "../utils/resolve-elements"
import {
    LayoutAnimationBuilder,
    parseAnimateLayoutArgs,
    type LayoutAnimationOptions,
} from "./LayoutAnimationBuilder"

/**
 * Animate layout changes made within `updateDom` on elements tagged
 * with `data-layout` or `data-layout-id`.
 *
 * ```
 * animateLayout(() => {
 *     element.style.justifyContent = "flex-end"
 * })
 * ```
 *
 * Styles updateDom changes, like a class swap's colours, animate with the
 * same transition. Set which with `styles`, or turn them off with
 * `styles: false`:
 *
 * ```
 * animateLayout(() => card.classList.toggle("open"), {
 *     duration: 0.3,
 *     styles: ["backgroundColor", "color"],
 * })
 * ```
 */
export function animateLayout(
    scopeOrUpdateDom: ElementOrSelector | (() => void),
    updateDomOrOptions?: (() => void) | LayoutAnimationOptions,
    options?: LayoutAnimationOptions
): LayoutAnimationBuilder {
    const { scope, updateDom, defaultOptions } = parseAnimateLayoutArgs(
        scopeOrUpdateDom,
        updateDomOrOptions,
        options
    )
    const builder = new LayoutAnimationBuilder(scope, updateDom, {
        ...activeScope.current?.transition,
        ...defaultOptions,
    })
    addBuilderToScope(builder)
    return builder
}
