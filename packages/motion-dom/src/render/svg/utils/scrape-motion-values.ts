import { isMotionValue } from "../../../value/utils/is-motion-value"
import type { MotionNodeOptions } from "../../../node/types"
import { transformPropOrder } from "../../utils/keys-transform"
import { scrapeMotionValuesFromProps as scrapeHTMLMotionValuesFromProps } from "../../html/utils/scrape-motion-values"
import type { VisualElement } from "../../VisualElement"

export function scrapeMotionValuesFromProps(
    props: MotionNodeOptions,
    prevProps: MotionNodeOptions,
    visualElement?: VisualElement
) {
    const newValues = scrapeHTMLMotionValuesFromProps(
        props,
        prevProps,
        visualElement
    )

    for (const key in props) {
        /**
         * A MotionValue child is rendered as text content by
         * DOMVisualElement, so it mustn't also be written as an attribute.
         */
        if (
            key !== "children" &&
            (isMotionValue(props[key as keyof typeof props]) ||
                isMotionValue(prevProps[key as keyof typeof prevProps]))
        ) {
            const targetKey = transformPropOrder.includes(key)
                ? "attr" + key[0].toUpperCase() + key.slice(1)
                : key

            newValues[targetKey] = props[key as keyof typeof props]
        }
    }

    return newValues
}
