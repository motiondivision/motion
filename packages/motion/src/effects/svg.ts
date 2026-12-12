import { readSVG } from "../render/read"
import { writeSVG } from "../render/write-svg"
import { isSVGElement } from "../utils/is-html-element"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import { createEffect } from "./create"

/**
 * Renders motion values to SVG elements: CSS properties as styles, other
 * values as attributes, `attr*` keys as attributes, and path drawing with
 * `pathLength`, `pathSpacing`, `pathOffset`.
 */
export const svgEffect = /* @__PURE__ */ createEffect<ElementOrSelector>(
    writeSVG,
    resolveElements,
    true,
    isSVGElement,
    readSVG
)
