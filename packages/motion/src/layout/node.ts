import type { JSAnimation } from "../animation/JSAnimation"
import type { VisualElement } from "../render/VisualElement"
import type { MotionValue } from "../value"

export interface Axis {
    min: number
    max: number
}

/**
 * A box in page coordinates (viewport plus scroll). Every box a node
 * holds is allocated once and mutated in place.
 */
export interface Box {
    x: Axis
    y: Axis
}

export type AxisName = "x" | "y"

export const axes: AxisName[] = ["x", "y"]

export const createBox = (): Box => ({
    x: { min: 0, max: 0 },
    y: { min: 0, max: 0 },
})

export const copyBox = (to: Box, from: Box) => {
    to.x.min = from.x.min
    to.x.max = from.x.max
    to.y.min = from.y.min
    to.y.max = from.y.max
}

export const boxEquals = (a: Box, b: Box) =>
    Math.abs(a.x.min - b.x.min) +
        Math.abs(a.x.max - b.x.max) +
        Math.abs(a.y.min - b.y.min) +
        Math.abs(a.y.max - b.y.max) <
    0.01

export const length = (axis: Axis) => axis.max - axis.min

/**
 * The projection of one axis, as computed in the last frame: the CSS
 * translate (already divided by the ancestors' scale) and scale, and the
 * map `p -> S * p + T` from the node's layout to the page that its
 * children are projected through.
 */
export interface AxisProjection {
    t_: number
    s_: number
    S_: number
    T_: number
}

/**
 * A node's progress through a layout animation, driven by a clock that
 * every node starting in the same frame with the same transition shares.
 */
export interface LayoutTrack {
    /** The clock (a JSAnimation of the progress, 0 to 1). */
    parent: LayoutClock
    readonly state: string
    stop(): void
    node_: ProjectionNode
    stopped_?: boolean
    frozen_: number
}

export interface LayoutClock extends JSAnimation<number> {
    tracks: LayoutTrack[]
    value_: MotionValue<number>
}

export interface LayoutAnchor {
    x: number
    y: number
}

const defaultAnchor: LayoutAnchor = { x: 0, y: 0 }

/**
 * The layout projection of one element. Fields are internal; options
 * (`layoutId_`, `type_`, `anchor_`, `crossfade_`, `transition_`) are set
 * by whoever drives the node: `animateLayout()` reads them from data
 * attributes.
 */
export class ProjectionNode {
    element_: HTMLElement
    ve_: VisualElement
    ownsVe_?: boolean
    off_: VoidFunction

    /** The nearest ancestor with a node. */
    parent_?: ProjectionNode
    children_ = new Set<ProjectionNode>()

    /** Shared layout: the lead this node follows, the nodes following it. */
    lead_?: ProjectionNode
    follows_ = new Set<ProjectionNode>()
    /** The node this one animates from (the previous lead of its stack). */
    resume_?: ProjectionNode

    /** Options */
    layoutId_?: string
    /** "position", "size", "preserve-aspect" or anything else (both). */
    type_?: string
    anchor_: LayoutAnchor | false = defaultAnchor
    crossfade_?: boolean
    transition_?: any

    /** Boxes (page coordinates) */
    layout_ = createBox()
    snap_ = createBox()
    from_ = createBox()
    relFrom_ = createBox()
    relTo_ = createBox()
    /** Where the node is shown in the current frame. */
    target_ = createBox()
    ax_: Record<AxisName, AxisProjection> = {
        x: { t_: 0, s_: 1, S_: 1, T_: 0 },
        y: { t_: 0, s_: 1, S_: 1, T_: 0 },
    }

    /** The flush that snapshotted / measured the node. */
    snapAt_ = 0
    measuredAt_ = 0
    /** Collection stamps of the current flush (before and after). */
    seen_ = 0
    found_ = 0
    owner_?: any
    hasFrom_?: boolean
    /** Projected relative to the parent's box. */
    rel_?: boolean

    track_?: LayoutTrack
    /** The track whose progress drives the node's crossfade. */
    fadeTrack_?: LayoutTrack
    /** 1: fading in (lead), 2: fading out (follow). */
    fade_ = 0
    /** 1: hidden by opacity, 2: hidden by visibility. */
    hidden_ = 0
    /** Put back in the document to fade out; removed at the end. */
    exit_?: boolean
    parentEl_?: Node | null
    next_?: Node | null

    /** Frame stamps */
    stamp_ = 0
    tree_ = 0
    measure_ = 0
    projecting_?: boolean
    /** Holds a will-change layer. */
    layer_?: boolean

    /** Projection styles written to the element */
    wrote_?: boolean
    willChange_?: boolean
    opacity_?: boolean
    visibility_ = ""
    saved_ = ""

    constructor(element: HTMLElement, ve: VisualElement, off: VoidFunction) {
        this.element_ = element
        this.ve_ = ve
        this.off_ = off
    }
}

export const setParent = (node: ProjectionNode, parent?: ProjectionNode) => {
    if (node.parent_ !== parent) {
        node.parent_?.children_.delete(node)
        parent?.children_.add(node)
        node.parent_ = parent
    }
}

export const setLead = (node: ProjectionNode, lead?: ProjectionNode) => {
    if (node.lead_ !== lead) {
        node.lead_?.follows_.delete(node)
        lead?.follows_.add(node)
        node.lead_ = lead
    }
}

/**
 * Shared layout stacks by `layoutId`: members in the order they joined;
 * the last one leads.
 */
export const stacks = /* @__PURE__ */ new Map<string, ProjectionNode[]>()

export const getStack = (id: string) => {
    let stack = stacks.get(id)
    stack || stacks.set(id, (stack = []))
    return stack
}

export const leaveStack = (node: ProjectionNode) => {
    const id = node.layoutId_
    const stack = id && stacks.get(id)
    if (stack) {
        const index = stack.indexOf(node)
        index > -1 && stack.splice(index, 1)
        stack.length || stacks.delete(id)
    }
}

/**
 * Adds `node` to its stack (if it isn't a member): it leads, and animates
 * from the previous lead.
 */
export const joinStack = (node: ProjectionNode) => {
    const stack = getStack(node.layoutId_!)
    if (!stack.includes(node)) {
        node.resume_ = stack[stack.length - 1]
        stack.push(node)
    }
}
