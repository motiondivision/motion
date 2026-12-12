import { readStyle } from "../render/read"
import { writeStyle } from "../render/write-style"
import { isHTMLElement, isSVGElement } from "../utils/is-html-element"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import { createEffect } from "./create"

/**
 * Renders motion values to the style of one or more elements, once per
 * frame: independent transforms composed into `transform`, default units,
 * CSS variables. The values become the elements' own values, which
 * `animate()` and `drag()` use too.
 */
export const styleEffect = /* @__PURE__ */ createEffect<ElementOrSelector>(
    writeStyle,
    resolveElements,
    true,
    (subject) => isHTMLElement(subject) || isSVGElement(subject),
    readStyle
)
