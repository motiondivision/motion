import { isTransformKey } from "../render/node"
import { correctedKeys } from "./correct"
import { Axis, Box, length, ProjectionNode } from "./node"

/**
 * Nodes that hold a will-change layer now.
 */
let held = 0

export const releaseLayer = (node: ProjectionNode) => {
    if (node.layer_) {
        node.layer_ = false
        held--
    }
}

const outside = (box: Axis, offset: number, start: number, size: number) =>
    box.max + offset < start - size || box.min + offset > start + 2 * size

/**
 * Whether a node moves somewhere near the viewport: its start or end box,
 * moved by its own translate, is less than a viewport away from it.
 */
const inView = (
    node: ProjectionNode,
    box: Box,
    scrollX: number,
    scrollY: number
) => {
    const { x = 0, y = 0 } = node.ve_.latestValues as any
    const ox = parseFloat(x) || 0
    const oy = parseFloat(y) || 0
    return !(
        outside(box.x, ox, scrollX, innerWidth) ||
        outside(box.y, oy, scrollY, innerHeight)
    )
}

/**
 * Whether a node would gain from a layer while it moves: it moves on its
 * own (not with a parent, not following a lead), near the viewport, it
 * doesn't repaint every frame anyway (another value of its own animates
 * off the compositor), it doesn't change size with a corrected border
 * radius or box shadow (which repaints), and it has no will-change of its
 * own.
 */
const wantsLayer = (node: ProjectionNode, scrollX: number, scrollY: number) => {
    const { ve_: ve, from_: from, layout_: layout } = node
    if (
        node.layer_ ||
        node.lead_ ||
        (!node.willChange_ && node.element_.style.willChange) ||
        !(
            inView(node, from, scrollX, scrollY) ||
            inView(node, layout, scrollX, scrollY)
        )
    ) {
        return false
    }
    let repaints: unknown
    ve.values.forEach(
        (value, key) =>
            (repaints ||=
                value.isAnimating() &&
                !isTransformKey(key) &&
                key !== "opacity")
    )
    if (repaints) return false
    const resizes =
        Math.abs(length(from.x) - length(layout.x)) > 0.5 ||
        Math.abs(length(from.y) - length(layout.y)) > 0.5
    return !(
        resizes &&
        correctedKeys.some((key) => (ve.latestValues as any)[key] !== undefined)
    )
}

/**
 * Gives a will-change layer to every node of a batch that starts moving
 * in one frame, or to none of them when the batch would take the layers
 * (with those held and the animations running on the compositor) past
 * the budget: 300, or 100 on a touch screen. Past it, layers cost more
 * memory and upload time than the repaints they save.
 */
export const grantLayers = (
    batch: ProjectionNode[],
    scrollX: number,
    scrollY: number
) => {
    const nodes = batch.filter((node) => wantsLayer(node, scrollX, scrollY))
    const budget = window.matchMedia?.("(pointer: coarse)").matches ? 100 : 300
    const running = document.getAnimations?.().length || 0
    if (held + running + nodes.length <= budget) {
        for (const node of nodes) node.layer_ = true
        held += nodes.length
    }
}
