import { writeAttr } from "../render/write-attr"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import { createEffect } from "./create"

/**
 * Renders motion values to attributes of one or more elements. `null` and
 * `undefined` remove the attribute.
 */
export const attrEffect = /* @__PURE__ */ createEffect<ElementOrSelector>(
    writeAttr,
    resolveElements
)
