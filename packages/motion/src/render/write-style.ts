import { isSVGElement } from "../utils/is-html-element"
import { formatValue } from "./build/units"
import {
    clearDirty,
    isTransformKey,
    isWritable,
    readWritable,
    RenderNode,
    styleOf,
    Writer,
} from "./node"
import { transformPropOrder } from "./transform-props"

const fnNames: Record<string, string> = {
    x: "translateX",
    y: "translateY",
    z: "translateZ",
    transformPerspective: "perspective",
    pathRotation: "rotate",
}

// Literal: a property read at module scope stops tree-shaking
const transformCount = 18

/**
 * Composes the node's independent transforms into one `transform` string
 * in `transformPropOrder` (then `pathRotation`), whatever the order they
 * were bound in. Values at their default are left out, and an identity
 * transform is `"none"`, unless one of its values is animating from a
 * transform the element shows (so it keeps one until the animation ends).
 *
 * Without independent transforms, it is the `transform` value itself, or
 * undefined when there is nothing to write. A visual element owner can
 * replace the result (`transformTemplate`).
 */
export const buildNodeTransform = (node: RenderNode): string | undefined => {
    let generated = ""
    let all = ""
    let found: unknown
    let animating: unknown

    for (let i = 0; i <= transformCount; i++) {
        const key = i < transformCount ? transformPropOrder[i] : "pathRotation"
        const value = readWritable(node, key)
        if (value === undefined) continue
        found = true
        const name = fnNames[key] || key
        const part =
            name +
            "(" +
            formatValue(name === "rotate" ? name : key, value) +
            ") "
        all += part
        if (parseFloat(value) !== (key.startsWith("scale") ? 1 : 0)) {
            generated += part
        }
        animating ||= node.values.get(key)?.isAnimating()
    }

    generated = generated.trim()
    const transform = found
        ? generated || (animating && node.shown_ ? all.trim() : "none")
        : readWritable(node, "transform")
    node.shown_ = transform !== "none"
    return node.owner_
        ? node.owner_.transform_(transform, generated)
        : transform
}

export const setStyle = (style: any, key: string, value: any) => {
    if (value !== undefined) {
        key.includes("-") ? style.setProperty(key, value) : (style[key] = value)
    }
}

const isOriginKey = (key: string) => key.startsWith("origin")

/**
 * 1 for keys of the transform group (`transform`, independent transforms),
 * 2 for the origin group, 0 for other keys.
 */
const groups: Record<string, number> = {}

export const groupOf = (key: string) =>
    (groups[key] ??= isTransformKey(key) ? 1 : isOriginKey(key) ? 2 : 0)

/**
 * Writes the transform (group 1) and transform origin (group 2) of a node.
 * SVG elements other than `<svg>` also get `transform-box: fill-box` and a
 * centred origin with their first transform, so they transform like HTML
 * elements, unless those values are set.
 */
export const writeGroups = (node: RenderNode, groups: number) => {
    const element = node.element_
    const style = styleOf(node)
    const get = (key: string) => readWritable(node, key)

    if (groups & 1) {
        const transform = buildNodeTransform(node)
        if (transform !== undefined) {
            style.transform = transform
            if (
                isSVGElement(element) &&
                element.tagName !== "svg" &&
                !node.box_
            ) {
                node.box_ = true
                get("transformBox") ?? (style.transformBox = "fill-box")
                get("originX") ??
                    get("originY") ??
                    get("originZ") ??
                    (style.transformOrigin = "50% 50%")
            }
        }
    }

    if (groups & 2) {
        style.transformOrigin =
            formatValue("originX", get("originX") ?? "50%") +
            " " +
            formatValue("originY", get("originY") ?? "50%") +
            " " +
            formatValue("originZ", get("originZ") ?? "0")
    }
}

/**
 * Writes the dirty keys of a node to its element's style: transforms
 * composed into `transform`, origins into `transform-origin`, CSS variables
 * (and other dashed names) with `setProperty`, other values with their
 * default unit.
 */
export const writeStyle: Writer = (node) => {
    const style = styleOf(node)
    let groups = 0
    for (const key of node.dirty_) {
        if (!isWritable(node, key)) continue
        const group = groupOf(key)
        group
            ? (groups |= group)
            : setStyle(style, key, formatValue(key, node.get_(key)))
    }
    clearDirty(node)
    groups && writeGroups(node, groups)
}
