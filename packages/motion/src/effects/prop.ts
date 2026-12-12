import { writeProp } from "../render/write-attr"
import { createEffect } from "./create"

/**
 * Renders motion values to properties of an object.
 */
export const propEffect = /* @__PURE__ */ createEffect<object>(
    writeProp,
    (target) => [target],
    false,
    (subject) => typeof subject === "object" && !!subject,
    (target: any, key) => target[key]
)
