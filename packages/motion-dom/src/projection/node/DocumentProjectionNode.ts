import { addDomEvent } from "../../events/add-dom-event"
import { measureDocumentScroll } from "../utils/measure"
import { createProjectionNode } from "./create-projection-node"

export const DocumentProjectionNode =
    /* @__PURE__ */ createProjectionNode<Window>({
        attachResizeListener: (
            ref: Window | Element,
            notify: VoidFunction
        ): VoidFunction => addDomEvent(ref, "resize", notify),
        measureScroll: () => {
            const scroll = measureDocumentScroll()
            const { body } = document
            const style = body && getComputedStyle(body)

            /**
             * Locking scroll with a fixed body and top: -scrollY moves
             * the scroll offset from the document to the body. Keep
             * measuring in page coordinates across lock and unlock.
             */
            if (style?.position === "fixed") {
                const { left, top } = body.getBoundingClientRect()
                // Ignore positive offsets, e.g. padding on the html element.
                scroll.x ||= Math.max(0, parseFloat(style.marginLeft) - left)
                scroll.y ||= Math.max(0, parseFloat(style.marginTop) - top)
            }

            return scroll
        },
        checkIsScrollRoot: () => true,
    })
