import { transformDefault } from "./read"
import { transformProps } from "./transform-props"
import { VisualElement } from "./VisualElement"

/**
 * The visual element of an HTML element: values are written to its style,
 * and read from its computed style.
 */
export class HTMLVisualElement<
    Instance extends HTMLElement = HTMLElement
> extends VisualElement<Instance> {
    type = "html"

    readValueFromInstance(instance: Instance, key: string): any {
        // While projected, the computed transform includes the projection.
        return this.projection && transformProps.has(key)
            ? transformDefault(key)
            : super.readValueFromInstance(instance, key)
    }
}
