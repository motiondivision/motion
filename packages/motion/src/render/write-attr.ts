import { isSVGElement } from "../utils/is-html-element"
import { clearDirty, type Writer } from "./node"

export const camelToDash = (key: string) =>
    key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())

/**
 * Sets an attribute, or removes it when the value is null or undefined.
 */
export const setAttr = (element: Element, name: string, value: any) =>
    value == null
        ? element.removeAttribute(name)
        : element.setAttribute(name, value)

/**
 * Writes the dirty keys of a node as attributes. `aria*` and `data*` keys
 * in camelCase become kebab case. Other keys use the element's own setter
 * when an HTML element has one (`value`, `contentEditable`).
 */
export const writeAttr: Writer = (node) => {
    const element = node.element_
    for (const key of node.dirty_) {
        const value = node.get_(key)
        const name = /^(aria|data)[A-Z]/.test(key) ? camelToDash(key) : key
        name === key &&
        value != null &&
        key in element &&
        !isSVGElement(element)
            ? (element[key] = value)
            : setAttr(element, name, value)
    }
    clearDirty(node)
}

/**
 * Writes the dirty keys of a node as properties of its object.
 */
export const writeProp: Writer = (node) => {
    const { dirty_: dirty, element_: element } = node
    for (let i = 0; i < dirty.length; i++) {
        element[dirty[i]] = node.get_(dirty[i])
    }
    clearDirty(node)
}
