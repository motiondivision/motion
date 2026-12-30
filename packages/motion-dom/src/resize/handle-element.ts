import { isSVGElement } from "../utils/is-svg-element"
import { ElementOrSelector, resolveElements } from "../utils/resolve-elements"
import { ResizeHandler } from "./types"

const resizeHandlers = new WeakMap<Element, Set<ResizeHandler<Element>>>()

let observer: ResizeObserver | undefined

/**
 * Not every supported browser reports borderBoxSize as an array, so fall back
 * to measuring the element.
 */
const measure = (target: Element, axis: "width" | "height") =>
    isSVGElement(target) && "getBBox" in target
        ? (target as SVGGraphicsElement).getBBox()[axis]
        : (target as HTMLElement)[
              axis === "width" ? "offsetWidth" : "offsetHeight"
          ]

const notifyAll = (entries: ResizeObserverEntry[]) =>
    entries.forEach(({ target, borderBoxSize }) => {
        const size = borderBoxSize?.[0]

        resizeHandlers.get(target)?.forEach((handler) => {
            handler(target, {
                get width() {
                    return size ? size.inlineSize : measure(target, "width")
                },
                get height() {
                    return size ? size.blockSize : measure(target, "height")
                },
            })
        })
    })

export function resizeElement(
    target: ElementOrSelector,
    handler: ResizeHandler<Element>
) {
    if (!observer && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(notifyAll)
    }

    const elements = resolveElements(target)

    elements.forEach((element) => {
        let elementHandlers = resizeHandlers.get(element)

        if (!elementHandlers) {
            elementHandlers = new Set()
            resizeHandlers.set(element, elementHandlers)
        }

        elementHandlers.add(handler)
        observer?.observe(element)
    })

    return () => {
        elements.forEach((element) => {
            const elementHandlers = resizeHandlers.get(element)!
            elementHandlers.delete(handler)
            elementHandlers.size || observer?.unobserve(element)
        })
    }
}
