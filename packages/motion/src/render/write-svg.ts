import { formatValue } from "./build/units"
import { toAttributeName } from "./build/svg"
import { clearDirty, isWritable, readWritable, styleOf, Writer } from "./node"
import { setAttr } from "./write-attr"
import { groupOf, setStyle, writeGroups } from "./write-style"

const isDrawKey = (key: string) =>
    key === "pathLength" || key === "pathSpacing" || key === "pathOffset"

/**
 * SVG geometry values that browsers take as CSS properties in px.
 */
const isGeometryKey = (key: string) => /^(c[xy]|r[xy]?)$/.test(key)

/**
 * Writes the dirty keys of a node to an SVG element:
 *
 * - transforms and origins as styles (see `writeGroups`), CSS variables
 *   with `setProperty`,
 * - `attrX`, `attrY`, `attrScale` (any `attr*` key) as the attribute of the
 *   rest of the name, in its default unit,
 * - `pathLength`, `pathSpacing`, `pathOffset` as a path normalised to a
 *   length of 1, `stroke-dasharray` and `stroke-dashoffset`; `pathSpacing`
 *   defaults to `1 - pathLength`,
 * - `d` as an attribute (a CSS `path("...")` is unwrapped),
 * - other CSS properties of the element as styles (`cx`, `r`... in px),
 *   anything else as an attribute (`offset` of a gradient `<stop>`
 *   included).
 */
export const writeSVG: Writer = (node) => {
    const element = node.element_
    const style = styleOf(node)
    let groups = 0
    let draw: unknown

    for (const key of node.dirty_) {
        if (!isWritable(node, key)) continue
        const value = node.get_(key)
        const group = groupOf(key)
        if (group) {
            groups |= group
        } else if (isDrawKey(key)) {
            draw = true
        } else if (key[0] === "-") {
            setStyle(style, key, value)
        } else if (/^attr[A-Z]/.test(key)) {
            const name = key[4].toLowerCase() + key.slice(5)
            setAttr(element, name, formatValue(name, value))
        } else if (key === "d") {
            setAttr(
                element,
                key,
                typeof value === "string"
                    ? value.replace(/^path\(["'](.*)["']\)$/, "$1")
                    : value
            )
        } else if (
            key === "offset" ? element.tagName !== "stop" : key in style
        ) {
            setStyle(
                style,
                key,
                typeof value === "number" && isGeometryKey(key)
                    ? value + "px"
                    : formatValue(key, value)
            )
        } else {
            setAttr(element, toAttributeName(key), value)
        }
    }
    clearDirty(node)

    groups && writeGroups(node, groups)

    if (draw) {
        const length = readWritable(node, "pathLength")
        if (length !== undefined) {
            const offset = readWritable(node, "pathOffset")
            setAttr(element, "pathLength", 1)
            setAttr(
                element,
                "stroke-dasharray",
                length + " " + (readWritable(node, "pathSpacing") ?? 1 - length)
            )
            offset !== undefined &&
                setAttr(element, "stroke-dashoffset", -offset)
        }
    }
}
