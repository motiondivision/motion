import type { VisualElement } from "../../../render/VisualElement"
import type { VisualElementDragControls } from "../VisualElementDragControls"

/**
 * The drag controls of each element that has them.
 *
 * This has its own file so code that only looks controls up, like
 * Reorder.Board, doesn't share a module with the class that makes them.
 * A bundler keeps a module whole, so it would put the class in the same
 * chunk.
 */
export const elementDragControls = /* @__PURE__ */ new WeakMap<
    VisualElement,
    VisualElementDragControls
>()
