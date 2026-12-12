import { adoptElement } from "../../render/adopt-element"
import { HTMLVisualElement } from "../../render/HTMLVisualElement"
import { visualElementStore } from "../../render/store"
import { SVGVisualElement } from "../../render/SVGVisualElement"
import type { VisualElement } from "../../render/VisualElement"
import { isSVGElement } from "../../utils/is-html-element"

/**
 * The visual element of an element a gesture moves: its existing one, or
 * a new one that takes over the values `animate()` or `styleEffect()`
 * bound to it (running animations included).
 */
export const getVisualElement = (element: Element): VisualElement => {
    let visualElement: any = visualElementStore.get(element)
    if (!visualElement?.scheduleRender) {
        const VisualElementType: any = isSVGElement(element)
            ? SVGVisualElement
            : HTMLVisualElement
        visualElement = new VisualElementType({
            props: {},
            visualState: { latestValues: {} },
        })
        adoptElement(element, visualElement)
        visualElement.mount(element)
        // Values handed over may not have been written yet
        visualElement.values.forEach((_: unknown, key: string) =>
            visualElement.node_.mark_(key)
        )
    }
    return visualElement
}
