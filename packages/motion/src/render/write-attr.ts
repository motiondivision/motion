import { isSVGElement } from "../utils/is-html-element"
import type { Writer } from "./node"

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
    node.dirty_.clear()
}

/**
 * Writes the dirty keys of a node as properties of its object.
 */
export const writeProp: Writer = (node) => {
    for (const key of node.dirty_) node.element_[key] = node.get_(key)
    node.dirty_.clear()
}
