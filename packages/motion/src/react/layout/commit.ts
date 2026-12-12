import { getValueTransition } from "../../animation/transition"
import { elementDragControls } from "../../gestures/drag/controls"
import { grantLayers, releaseLayer } from "../../layout/budget"
import { addTrack, createClock, endFade } from "../../layout/clock"
import { measureNodes, nextFlush } from "../../layout/flush"
import { activate, refresh } from "../../layout/frame"
import {
    Axis,
    axes,
    Box,
    boxEquals,
    copyBox,
    createBox,
    joinStack,
    LayoutClock,
    leaveStack,
    length,
    ProjectionNode,
    setLead,
    stacks,
} from "../../layout/node"
import { disposeNode, findParent } from "../../layout/registry"
import type { VisualElement } from "../../render/VisualElement"
import { clamp } from "../../utils/clamp"
import { mixNumber as mix } from "../../utils/mix-number"
import { layoutState } from "./state"

/**
 * A projection node driven by a motion component.
 */
export interface MotionLayoutNode extends ProjectionNode {
    /** The flush the node is queued for a snapshot in. */
    queued_?: number
    /** Its layout before this flush measured it again. */
    old_?: Box
    /** Its presence is gone: it hands the lead of its `layoutId` back. */
    exiting_?: boolean
    /** Tells its presence its exit is done (once it no longer shows). */
    release_?: VoidFunction
    /** Disposed of. */
    gone_?: boolean
    /** Stamps of the current commit. */
    out_?: number
    kid_?: number
    /** Its listeners for the layout animation callbacks. */
    offs_?: VoidFunction[]
    /** Its `layoutDependency`. */
    dep_?: any
    /** Only measured (`layoutScroll`, `layoutRoot`): never animates. */
    still_?: boolean
    /** Queues its snapshot (called by its `LayoutGroup`). */
    willUpdate?: VoidFunction
}

type Node = MotionLayoutNode

/**
 * The layout transition when none is given.
 */
const defaultTransition = { duration: 0.45, ease: [0.4, 0, 0.1, 1] }

let id = 0
let queue: Node[] = []
let snapped: Node[] = []
let added: Node[] = []
let leaving: Node[] = []
let scheduled = false
const nodes = /* @__PURE__ */ new Set<Node>()

/**
 * Stops every layout animation and projection.
 */
const reset = () =>
    nodes.forEach((node) => {
        node.track_ = node.fadeTrack_ = undefined
        node.fade_ = node.hidden_ = 0
        setLead(node)
        releaseLayer(node)
        node.projecting_ = false
        activate(node)
    })

/**
 * The flush the nodes snapshotted now belong to: they are measured and
 * animated together once React has changed the DOM.
 */
const current = () => id || (id = nextFlush())

/**
 * Queues a snapshot of `node`: its layout before React changes the DOM,
 * taken with every other queued one by `flushSnapshots()`.
 */
export const willUpdate = (node: Node) => {
    const flush = current()
    if (node.queued_ !== flush && !node.gone_) {
        node.queued_ = flush
        queue.push(node)
    }
}

const px = (v: any, size: number) =>
    typeof v === "string" && v.endsWith("%")
        ? (parseFloat(v) / 100) * size
        : parseFloat(v) || 0

/**
 * The translate and scale of a motion ancestor without a node (whose
 * transform the measurements include), and its box: read once per pass.
 */
const transformOf = (ve: VisualElement) => {
    const v: any = ve.latestValues
    const sx = (v.scaleX ?? 1) * (v.scale ?? 1)
    const sy = (v.scaleY ?? 1) * (v.scale ?? 1)
    const x = v.x ?? v.translateX
    const y = v.y ?? v.translateY
    if (sx === 1 && sy === 1 && !parseFloat(x) && !parseFloat(y)) return 0
    const box = ve.measureViewportBox()
    const root = document.documentElement
    const cx = (box.x.min + box.x.max) / 2 + root.scrollLeft
    const cy = (box.y.min + box.y.max) / 2 + root.scrollTop
    const tx = px(x, length(box.x) / sx)
    const ty = px(y, length(box.y) / sy)
    return [cx - tx, cy - ty, cx, cy, sx, sy]
}

/**
 * Measures `nodes` (into their layout, or snapshot), without the
 * translate and scale of their motion ancestors that have no node (those
 * with one are measured without theirs).
 */
const measure = (nodes: Node[], layout?: boolean) => {
    measureNodes(nodes, layout)
    const found = new Map<VisualElement, number[] | 0>()
    for (const node of nodes) {
        const box = layout ? node.layout_ : node.snap_
        for (let ve = node.ve_.parent; ve; ve = ve.parent) {
            if (ve.projection) continue
            let t = found.get(ve)
            t === undefined && found.set(ve, (t = transformOf(ve)))
            if (t) {
                for (let i = 0; i < 2; i++) {
                    const axis = box[axes[i]]
                    axis.min = t[i] + (axis.min - t[i + 2]) / t[i + 4]
                    axis.max = t[i] + (axis.max - t[i + 2]) / t[i + 4]
                }
            }
        }
    }
}

/**
 * Snapshots the queued nodes, in one pass (before React changes the DOM):
 * a projecting node where it is shown now (so an interrupted animation
 * goes on from there), others by measuring.
 */
export const flushSnapshots = () => {
    if (!queue.length) return
    const nodes = queue.filter(
        (node) => node.snapAt_ !== id && node.element_.isConnected
    )
    queue = []
    const reads: Node[] = []
    refresh(nodes)
    for (const node of nodes) {
        node.snapAt_ = id
        node.projecting_ ? copyBox(node.snap_, node.target_) : reads.push(node)
        snapped.push(node)
    }
    measure(reads)
}

/**
 * Snapshots a node that is leaving where it was last shown, without a
 * read (React may have changed the DOM already).
 */
export const keepSnapshot = (node: Node) => {
    const flush = current()
    if (node.snapAt_ !== flush && node.measuredAt_) {
        node.snapAt_ = node.queued_ = flush
        refresh([node])
        copyBox(node.snap_, node.projecting_ ? node.target_ : node.layout_)
        snapped.push(node)
    }
}

/**
 * Measures and animates the nodes of the current flush once React's commit
 * (and every effect it runs) is over.
 */
export const scheduleCommit = () => {
    if (!scheduled) {
        scheduled = true
        queueMicrotask(commit)
    }
}

/** A node that mounted: measured in the next commit. */
export const addNode = (node: Node) => {
    layoutState.reset_ = reset
    nodes.add(node)
    current()
    added.push(node)
    scheduleCommit()
}

/** A node that may have left the document. */
export const leaveNode = (node: Node) => {
    current()
    leaving.push(node)
    scheduleCommit()
}

export const disposeLayoutNode = (node: Node) => {
    if (!node.gone_) {
        node.gone_ = true
        nodes.delete(node)
        disposeNode(node)
    }
}

const aspect = (box: Box) => length(box.x) / length(box.y)

/**
 * Fits the start box to the layout for `layout="position"` (the size
 * snaps), `"size"` (the position snaps), `"x"` and `"y"` (the other axis
 * snaps) and `"preserve-aspect"` (as `"position"` when the aspect ratio
 * changes).
 */
const fitFrom = (from: Box, layout: Box, type?: string) => {
    if (type === "preserve-aspect") {
        if (!(Math.abs(aspect(from) - aspect(layout)) > 0.2)) return
        type = "position"
    }
    for (const key of axes) {
        const f = from[key]
        const l = layout[key]
        if (type === "size") {
            f.max = l.min + length(f)
            f.min = l.min
        } else if (type === "position") {
            f.max = f.min + length(l)
        } else if (type && type !== key) {
            f.min = l.min
            f.max = l.max
        }
    }
}

/**
 * Whether a node or an ancestor crossfades, so it doesn't need to.
 */
const fades = (node?: ProjectionNode): unknown =>
    node && (node.fade_ || fades(node.parent_))

const reducesMotion = (props: any) =>
    props.reducedMotion === "always" ||
    (props.reducedMotion === "user" &&
        !!window.matchMedia?.("(prefers-reduced-motion)").matches)

/**
 * The transition of a node's layout animation: `transition.layout`, or
 * `transition`. Instant with reduced motion or after
 * `useInstantLayoutTransition()`. `mass: "auto"` gives the node a mass
 * from its size (1 for 100x100) and scales damping with its square root.
 */
const transitionOf = (node: Node, isInstant: boolean): [any, any] => {
    if (isInstant || reducesMotion(node.ve_.getProps()))
        return [0, { type: false }]
    let key: any = node.transition_ || 1
    let transition: any =
        getValueTransition(node.transition_ || {}, "layout") ||
        defaultTransition
    if (transition.mass === "auto") {
        key = node
        const { layout_: layout } = node
        const mass = clamp(
            0.1,
            10,
            Math.sqrt(length(layout.x) * length(layout.y)) / 100
        )
        transition = {
            ...transition,
            mass,
            damping: transition.damping && transition.damping * Math.sqrt(mass),
        }
    }
    return [key, { layout: transition }]
}

const centreOf = (box: Box) => ({
    x: (box.x.min + box.x.max) / 2,
    y: (box.y.min + box.y.max) / 2,
})

const isRunning = (node: Node) => node.track_ && !node.track_.stopped_

/**
 * Sets `to` to `box` relative to the anchor point of `parent`.
 */
const relative = (
    to: Box,
    box: Box,
    parent: Box,
    anchor: { x: number; y: number }
) => {
    for (const key of axes) {
        const p: Axis = parent[key]
        const offset = mix(p.min, p.max, anchor[key])
        to[key].min = box[key].min - offset
        to[key].max = box[key].max - offset
    }
}

const moveBox = (box: Box, dx: number, dy: number) => {
    box.x.min += dx
    box.x.max += dx
    box.y.min += dy
    box.y.max += dy
}

const move = (node: Node, dx: number, dy: number) => {
    moveBox(node.from_, dx, dy)
    moveBox(node.layout_, dx, dy)
}

/**
 * Moves the layout of the descendants of `node` that weren't measured by
 * the shift of `node`'s layout: they moved with it.
 */
const shift = (node: Node, flush: number, dx: number, dy: number) => {
    node.children_.forEach((child: Node) => {
        if (child.measuredAt_ === flush) return
        moveBox(child.layout_, dx, dy)
        shift(child, flush, dx, dy)
    })
}

/**
 * After React's commit: the nodes snapshotted or mounted since the last
 * commit are measured (in one pass), with the children animating relative
 * to one of them, shared layout stacks are settled, and every node whose
 * layout changed animates from its snapshot (or from the previous lead of
 * its `layoutId`) to its new layout. Nodes that left the document leave
 * their stacks and are disposed of.
 */
const commit = () => {
    scheduled = false
    flushSnapshots()
    const flush = current()
    id = 0
    const isInstant = layoutState.instant_
    layoutState.instant_ = false
    const before = snapped
    const mounted = added
    const candidates = leaving
    snapped = []
    added = []
    leaving = []

    const after: Node[] = []
    const removed: Node[] = []
    const take = (node: Node) => {
        if (node.found_ !== flush && !node.gone_) {
            node.found_ = flush
            after.push(node)
        }
    }
    const remove = (node: Node) => {
        if (node.out_ !== flush && !node.gone_) {
            node.out_ = flush
            removed.push(node)
        }
    }
    for (const list of [before, mounted, candidates]) {
        for (const node of list) {
            node.element_.isConnected
                ? list !== candidates && take(node)
                : remove(node)
        }
    }
    ;(globalThis as any).DBG &&
        console.log(
            "commit",
            flush,
            before.length,
            mounted.length,
            candidates.length,
            after.length,
            removed.length
        )
    if (!after.length && !removed.length) return

    for (const node of after) {
        node.resume_ = undefined
        node.mixFrom_ = undefined
        node.blend_ = false
        node.layoutId_ && joinStack(node)
        /**
         * Taking over from an element with the same `layoutDependency`
         * isn't a change to animate.
         */
        const from = node.resume_ as Node | undefined
        if (from && node.dep_ !== undefined && from.dep_ === node.dep_) {
            node.resume_ = undefined
        }
    }

    /**
     * An exiting lead hands the lead back to the previous member of its
     * stack, which animates from it while it follows.
     */
    for (const node of after) {
        const stack = node.exiting_ && stacks.get(node.layoutId_!)
        if (!stack || stack.length < 2 || stack[stack.length - 1] !== node)
            continue
        stack.pop()
        stack.unshift(node)
        const lead = stack[stack.length - 1] as Node
        lead.resume_ = node
        take(lead)
    }

    for (const node of removed) {
        const stack = node.layoutId_ && stacks.get(node.layoutId_)
        if (!stack) continue
        const wasLead = stack[stack.length - 1] === node
        leaveStack(node)
        const lead = wasLead && (stack[stack.length - 1] as Node)
        if (lead && !lead.resume_) {
            lead.resume_ = node
            take(lead)
        }
    }

    for (const node of after) findParent(node)

    for (const node of after) {
        const stack = node.layoutId_ && stacks.get(node.layoutId_)
        if (!stack) {
            setLead(node)
            node.hidden_ = node.fade_ = 0
            continue
        }
        const lead = stack[stack.length - 1]
        if (node !== lead) {
            setLead(node, lead)
            releaseLayer(node)
            continue
        }
        setLead(node)
        node.hidden_ = 0
        const from = node.resume_
        if (!from) continue
        node.fade_ = node.hidden_ = 0
        node.mixFrom_ = from
        if (from.element_.isConnected && from.layoutId_ === node.layoutId_) {
            setLead(from, node)
            releaseLayer(from)
            from.fade_ = 0
            from.hidden_ = 0
            if (node.crossfade_ === false) {
                /**
                 * Without a crossfade the old element is hidden at once and
                 * both show the new one's opacity.
                 */
                from.hidden_ = 2
                node.blend_ = from.blend_ = true
            } else if (!fades(node) && !fades(from)) {
                node.fade_ = 1
                from.fade_ = 2
            }
        } else node.blend_ = true
    }

    /**
     * Children animating relative to a node measured now are measured
     * with it, so they follow its new layout.
     */
    const kids: Node[] = []
    for (const node of after) {
        node.children_.forEach((child: Node) => {
            if (
                child.found_ !== flush &&
                child.kid_ !== flush &&
                child.rel_ &&
                isRunning(child)
            ) {
                child.kid_ = flush
                kids.push(child)
            }
        })
    }
    const measured = after.concat(kids)
    for (const node of measured) {
        if (node.measuredAt_) copyBox((node.old_ ||= createBox()), node.layout_)
        else node.old_ = undefined
        node.measuredAt_ = flush
    }
    measure(measured, true)

    for (const node of measured) {
        const old = node.old_
        if (old) {
            const dx = node.layout_.x.min - old.x.min
            const dy = node.layout_.y.min - old.y.min
            ;(dx || dy) && shift(node, flush, dx, dy)
        }
    }

    for (const node of after) {
        let source = node.resume_
        while (source && source.snapAt_ !== flush && source !== node) {
            source = source.resume_
        }
        const shared = source && source !== node
        const box = shared
            ? source!.snap_
            : node.snapAt_ === flush
            ? node.snap_
            : undefined
        node.hasFrom_ = !!box
        copyBox(node.from_, box || node.layout_)
        box && fitFrom(node.from_, node.layout_, node.type_)

        ;(globalThis as any).DBG &&
            console.log(
                "measure",
                node.element_.id,
                JSON.stringify(node.layout_),
                JSON.stringify(node.from_),
                node.hasFrom_,
                !!node.resume_
            )
        node.ve_.notify("LayoutMeasure", node.layout_, node.from_)
        /**
         * A running animation whose layout didn't change goes on.
         */
        if (
            !shared &&
            isRunning(node) &&
            node.old_ &&
            boxEquals(node.old_, node.layout_)
        ) {
            node.kid_ = flush
            kids.push(node)
        }
    }

    for (const node of kids) {
        const parent = node.parent_
        node.rel_ &&
            parent &&
            relative(
                node.relTo_,
                node.layout_,
                parent.layout_,
                node.anchor_ as any
            )
        activate(node)
    }

    const clocks = new Map<any, LayoutClock>()
    const batch: ProjectionNode[] = []
    for (const node of after) {
        if (node.kid_ === flush) continue
        const { parent_: parent, anchor_: anchor, layout_: layout } = node
        const parentMeasured = parent?.measuredAt_ === flush
        const rel = (node.rel_ = !!(
            !node.lead_ &&
            parent &&
            anchor &&
            (parentMeasured || parent.projecting_)
        ))
        if (rel) {
            relative(node.relTo_, layout, parent!.layout_, anchor as any)
            node.hasFrom_
                ? relative(
                      node.relFrom_,
                      node.from_,
                      parentMeasured ? parent!.from_ : parent!.target_,
                      anchor as any
                  )
                : copyBox(node.relFrom_, node.relTo_)
        }
        const start = rel ? node.relFrom_ : node.from_
        const end = rel ? node.relTo_ : layout
        const changed =
            !node.lead_ &&
            !node.still_ &&
            (rel || node.hasFrom_) &&
            !boxEquals(start, end) &&
            !elementDragControls.get(node.ve_)?.isDragging
        node.path_ = undefined
        if (changed) {
            const [key, transition] = transitionOf(node, isInstant)
            const path = transition.layout?.path
            if (path) {
                node.path_ = path(centreOf(start), centreOf(end))
                node.point_ ||= { x: 0, y: 0 }
            }
            let clock = clocks.get(key)
            if (!clock) clocks.set(key, (clock = createClock(transition)))
            addTrack(clock, node)
            batch.push(node)
        } else {
            node.track_ = undefined
            releaseLayer(node)
            activate(node)
        }
        if (node.fade_ === 1) {
            node.fadeTrack_ = node.track_
            node.track_ || endFade(node)
        }
    }

    /**
     * The layer budget counts a node near the viewport by its boxes moved
     * by its own translate: its motion ancestors' translates move it too.
     */
    const moved: [Node, number, number][] = []
    for (const node of batch as Node[]) {
        releaseLayer(node)
        let dx = 0
        let dy = 0
        for (let ve = node.ve_.parent; ve; ve = ve.parent) {
            const { x, y } = ve.latestValues as any
            dx += parseFloat(x) || 0
            dy += parseFloat(y) || 0
        }
        if (dx || dy) {
            moved.push([node, dx, dy])
            move(node, dx, dy)
        }
    }
    const root = document.documentElement
    grantLayers(batch, root.scrollLeft, root.scrollTop)
    for (const [node, dx, dy] of moved) move(node, -dx, -dy)
    for (const node of removed) disposeLayoutNode(node)
    /**
     * An exiting node is done once it no longer shows: at once, or when
     * the lead it follows has animated.
     */
    for (const node of after) {
        const lead = node.exiting_ && node.lead_
        if (lead && lead.track_) {
            const off = lead.ve_.on("LayoutAnimationComplete", () => {
                off()
                node.release_?.()
            })
        } else node.exiting_ && node.release_?.()
    }
}
