import { isHTMLElement } from "motion-dom"

interface Inset {
    x: number
    y: number
}

/**
 * The insets measured so far this frame. Targets tend to share most of
 * their offset parents, and each layout read costs more than a lookup.
 */
export type Insets = Map<Element, Inset>

export function calcInset(
    element: Element,
    container: Element,
    insets: Insets = new Map()
): Inset {
    const measured = insets.get(element)
    if (measured) return measured

    const inset = { x: 0, y: 0 }
    if (element === container) return inset

    insets.set(element, inset)
    let parent: Element | null | undefined
    if (isHTMLElement(element)) {
        inset.x = element.offsetLeft
        inset.y = element.offsetTop
        parent = element.offsetParent
    } else if (element.tagName === "svg") {
        /**
         * This isn't an ideal approach to measuring the offset of <svg /> tags.
         * It would be preferable, given they behave like HTMLElements in most ways
         * to use offsetLeft/Top. But these don't exist on <svg />. Likewise we
         * can't use .getBBox() like most SVG elements as these provide the offset
         * relative to the SVG itself, which for <svg /> is usually 0x0.
         */
        parent = element.parentElement!
        const box = element.getBoundingClientRect()
        const parentBox = parent.getBoundingClientRect()
        inset.x = box.left - parentBox.left
        inset.y = box.top - parentBox.top
    } else if (element instanceof SVGGraphicsElement) {
        const box = element.getBBox()
        inset.x = box.x
        inset.y = box.y
        parent = element.ownerSVGElement
    }

    if (parent) {
        const parentInset = calcInset(parent, container, insets)
        inset.x += parentInset.x
        inset.y += parentInset.y
    }

    return inset
}
