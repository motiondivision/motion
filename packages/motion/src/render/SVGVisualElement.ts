import type { MotionValue } from "../value"
import { isMotionValue } from "../value"
import type { Writer } from "./node"
import { readSVG } from "./read"
import { transformProps } from "./transform-props"
import { VisualElement } from "./VisualElement"
import { writeSVG } from "./write-svg"

/**
 * The visual element of an SVG element: values are written as styles when
 * the element supports them as CSS properties, otherwise as attributes,
 * as `svgEffect` does.
 */
export class SVGVisualElement<
    Instance extends SVGElement = SVGElement
> extends VisualElement<Instance> {
    type = "svg"

    writer_(): Writer {
        return writeSVG
    }

    readValueFromInstance(instance: Instance, key: string): any {
        return readSVG(instance, key)
    }

    /**
     * Motion values in `style` and attribute props. As props, `x`, `y`
     * and `scale` are the attributes, so they bind as `attrX`...
     */
    scrapeMotionValues_(props: any): Record<string, MotionValue> {
        const found = super.scrapeMotionValues_(props)
        for (const key in props) {
            const value = props[key]
            if (isMotionValue(value) && key !== "children") {
                found[
                    transformProps.has(key)
                        ? "attr" + key[0].toUpperCase() + key.slice(1)
                        : key
                ] = value
            }
        }
        return found
    }
}
