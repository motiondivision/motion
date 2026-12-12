import type { Writer } from "./node"
import { VisualElement } from "./VisualElement"
import { writeProp } from "./write-attr"

/**
 * The visual element of a plain object: values are written to (and read
 * from) its properties.
 */
export class ObjectVisualElement extends VisualElement<any> {
    type = "object"

    writer_(): Writer {
        return writeProp
    }

    readValueFromInstance(instance: any, key: string): any {
        return instance[key]
    }
}
