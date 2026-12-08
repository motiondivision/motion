import type { Box } from "motion-utils"
import { calcLength } from "../geometry/delta-calc"
import { createBox } from "../geometry/models"
import type { IProjectionNode } from "./types"

/**
 * layout="reflow" animates an element's real width and height, so its
 * content reflows every frame and isn't stretched. Its position still
 * animates with a transform.
 *
 * Each frame, before projections are calculated, the root writes each
 * reflowing element its size. That changes real layout, which can move
 * the element and any other element in the tree. So while any element
 * reflows, every node reads its live layout offset, and projects from
 * there rather than from the layout it measured at the start.
 */

/**
 * Written over while an element reflows, so the size it's given is the
 * size it takes.
 */
const reflowStyles: Record<string, string> = {
    boxSizing: "border-box",
    flexGrow: "0",
    flexShrink: "0",
    flexBasis: "auto",
    minWidth: "0",
    minHeight: "0",
    maxWidth: "none",
    maxHeight: "none",
}

/**
 * The size an element should be given this frame: that of the box it's
 * animating through. Undefined once that box is its layout's size.
 */
export function getReflowSize(node: IProjectionNode): number[] | undefined {
    const { target } = (node as any).getLead() as IProjectionNode
    const layout = node.layout?.layoutBox
    if (!target || !layout || node.isSVG) return

    const x = calcLength(target.x)
    const y = calcLength(target.y)

    return Math.abs(x - calcLength(layout.x)) > 0.01 ||
        Math.abs(y - calcLength(layout.y)) > 0.01
        ? [x, y]
        : undefined
}

export function applyReflowSize(node: IProjectionNode, size: number[]) {
    const style = (node.instance as HTMLElement).style as any
    let restore = node.reflowRestore
    if (!restore) {
        restore = node.reflowRestore = {
            width: style.width,
            height: style.height,
        }
        for (const key in reflowStyles) {
            restore[key] = style[key]
            style[key] = reflowStyles[key]
        }
    }
    style.width = size[0] + "px"
    style.height = size[1] + "px"
}

export function clearReflowSize(node: IProjectionNode) {
    const restore = node.reflowRestore
    if (!restore || !node.instance) return
    const style = (node.instance as HTMLElement).style as any
    for (const key in restore) style[key] = restore[key]
    node.reflowRestore = undefined
}

/**
 * An element's layout box, from its offsets, which transforms don't
 * change. Only differences between two reads are used, so the scroll of
 * containers, which offsets leave out, cancels out.
 */
function readLiveBox(node: IProjectionNode): number[] | undefined {
    let element = node.instance as HTMLElement | null
    if (!element || node.isSVG || !("offsetLeft" in element)) return
    const box = [0, 0, element.offsetWidth, element.offsetHeight]
    while (element) {
        box[0] += element.offsetLeft
        box[1] += element.offsetTop
        element = element.offsetParent as HTMLElement | null
    }
    return box
}

/**
 * Run by the root each frame, after targets are resolved and before
 * projections are calculated.
 */
export function updateReflow(root: IProjectionNode) {
    const nodes = root.nodes! as unknown as IProjectionNode[]
    let isReflowing = false

    nodes.forEach((node) => {
        node.reflowSize =
            node.options.animationType === "reflow"
                ? getReflowSize(node)
                : undefined
        if (node.reflowSize || node.reflowRestore) isReflowing = true
    })

    if (!isReflowing) {
        if (root.isReflowing) {
            root.isReflowing = false
            nodes.forEach((node) => {
                node.liveBase = node.liveDelta = undefined
            })
        }
        return
    }

    /**
     * Read every layout before the first size is written: it's the layout
     * the animations are heading to.
     */
    if (!root.isReflowing) {
        nodes.forEach((node) => (node.liveBase = readLiveBox(node)))
        root.isReflowing = true
    }

    nodes.forEach((node) =>
        node.reflowSize
            ? applyReflowSize(node, node.reflowSize)
            : clearReflowSize(node)
    )

    /**
     * One layout, for every read that follows.
     */
    nodes.forEach((node) => {
        const base = node.liveBase
        const live = base && readLiveBox(node)
        const prev = node.liveDelta
        const delta = (node.liveDelta = live && live.map((v, i) => v - base![i]))
        if (delta && (!prev || delta.some((v, i) => v !== prev[i]))) {
            node.isProjectionDirty = true
        }
    })
}

/**
 * The box a reflowing element is projected from: its live position, at
 * the size it's been given, as it appears through its ancestors'
 * transforms.
 */
export function reflowSource(node: IProjectionNode): Box {
    const { layoutCorrected, reflowSize, treeScale } = node
    if (!reflowSize) return layoutCorrected
    const box = (node.reflowBox ||= createBox())
    box.x.min = layoutCorrected.x.min
    box.x.max = box.x.min + reflowSize[0] * treeScale!.x
    box.y.min = layoutCorrected.y.min
    box.y.max = box.y.min + reflowSize[1] * treeScale!.y
    return box
}

/**
 * Shift a layout box to where the element is laid out now.
 */
export function applyLiveDelta(box: Box, delta?: number[]) {
    if (!delta) return
    box.x.min += delta[0]
    box.x.max += delta[0] + delta[2]
    box.y.min += delta[1]
    box.y.max += delta[1] + delta[3]
}
