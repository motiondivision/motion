import { frame, frameData } from "../../frame"
import { time } from "../../frame/time"
import { activeDrags } from "../../gestures/drag/controls"
import { releaseLayer } from "../../layout/budget"
import {
    commitNodes,
    MotionLayoutNode,
    nextFlush,
    snapshot,
    snapVelocity,
    take,
} from "../../layout/commit"
import { activate, refresh } from "../../layout/frame"
import { copyBox, joinStack, setLead, stacks } from "../../layout/node"
import { disposeNode } from "../../layout/registry"
import { layoutState } from "./state"

export type { MotionLayoutNode }

type Node = MotionLayoutNode

let id = 0
let queue: Node[] = []
let snapped: Node[] = []
let added: Node[] = []
let leaving: Node[] = []
let scheduled = false
/** The flush the dragged elements were last measured in. */
let refreshed = 0
/** Nodes that left a `layoutId` since the last commit, by that id. */
let left = new Map<string, Node>()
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
export const current = () => id || (id = nextFlush())

/**
 * Queues a snapshot of `node`: its layout before React changes the DOM,
 * taken with every other queued one by `flushSnapshots()`.
 */
export const willUpdate = (node: Node) => {
    const flush = current()
    if (node.queued_ !== flush && !node.gone_) {
        node.queued_ = flush
        queue.push(node)
        /**
         * A `layoutRoot` above it is snapshotted with it: it animates
         * relative to that root.
         */
        for (let a = node.parent_ as Node | undefined; a; a = a.parent_)
            a.layoutRoot_ && willUpdate(a)
    }
}

/**
 * Snapshots the queued nodes, in one pass (before React changes the DOM).
 */
export const flushSnapshots = (safe?: boolean) => {
    /**
     * Before React changes the DOM, the layout of every dragged element is
     * measured again: a later shift is React's, and moves it with its
     * layout (one that happened outside a render doesn't).
     */
    if (safe && id && refreshed !== id) {
        refreshed = id
        activeDrags.forEach((controls) => controls.relayout_(true))
    }
    if (!queue.length) return
    const nodes = queue.filter(
        (node) => node.snapAt_ !== id && node.element_.isConnected
    )
    queue = []
    snapshot(nodes, id)
    snapped = snapped.concat(nodes)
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
        snapVelocity(node, new Map())
        node.snapShown_ = node.shown_
        node.dragFrom_ = undefined
        copyBox(
            node.snap_,
            (node.live_ = node.projecting_) ? node.target_ : node.layout_
        )
        snapped.push(node)
    }
}

let commitAt = 0

/**
 * Measures and animates the nodes of the current flush once React's commit
 * (and every effect it runs) is over.
 */
export const scheduleCommit = () => {
    if (!scheduled) {
        scheduled = true
        // The clock now, held for the commit's effects (see commit()).
        commitAt = time.now()
        /**
         * After the microtasks queued in the same commit, which may still
         * write layout (`popLayout` corrects popped elements' offsets).
         */
        queueMicrotask(() => queueMicrotask(commit))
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

/**
 * A node leaves its `layoutId`: the node that takes it next animates from
 * it.
 */
export const leaveId = (node: Node) => {
    left.set(node.layoutId_!, node)
    willUpdate(node)
}

/**
 * Forgets a node. One whose element left the document as a commit is
 * pending is forgotten by that commit, after it hands its `layoutId` on.
 */
export const disposeLayoutNode = (node: Node, soon?: boolean) => {
    if (soon && scheduled && !node.element_.isConnected) {
        leaveNode(node)
    } else if (!node.gone_) {
        node.gone_ = true
        nodes.delete(node)
        disposeNode(node)
    }
}

/**
 * After React's commit: the nodes snapshotted or mounted since the last
 * commit join their stacks and are committed (measured and animated, see
 * `commitNodes()`). Nodes that left the document are disposed of.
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
    const leavers = left
    left = new Map()
    const candidates = leaving
    snapped = []
    added = []
    leaving = []

    const after: Node[] = []
    const removed: Node[] = []
    const remove = (node: Node) => {
        if (node.out_ !== flush && !node.gone_) {
            node.out_ = flush
            removed.push(node)
        }
    }
    for (const list of [before, mounted, candidates]) {
        for (const node of list) {
            node.element_.isConnected
                ? list !== candidates && take(after, node, flush)
                : remove(node)
        }
    }
    if (!after.length && !removed.length) return

    for (const node of after) {
        node.resume_ = undefined
        node.mixFrom_ = undefined
        node.blend_ = false
        if (node.layoutId_) {
            joinStack(node)
            const lead = node.resume_ as Node | undefined
            const leaver = leavers.get(node.layoutId_)
            if (lead && node.switched_) {
                /**
                 * A shown element switching to a `layoutId` takes over at
                 * once: the lead stays hidden behind it.
                 */
                node.resume_ = undefined
                setLead(lead, node)
                lead.hidden_ = 2
                releaseLayer(lead)
                activate(lead)
            } else if (
                !lead &&
                leaver &&
                leaver !== node &&
                leaver.snapAt_ === flush &&
                leaver.element_.isConnected
            ) {
                node.resume_ = leaver
            }
        }
        node.switched_ = false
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
        take(after, lead, flush)
    }

    commitNodes(before, after, removed, flush, isInstant)
    for (const node of removed) disposeLayoutNode(node)
    /**
     * The projections are written now, so the frame that shows React's
     * changes shows them too. Animations started by the commit's effects
     * render at the time they started (the clock read when it was
     * scheduled, which they read too).
     */
    if (!frameData.isProcessing) {
        frameData.timestamp = commitAt
        frameData.isProcessing = true
        frame.update.process(frameData)
        frame.preRender.process(frameData)
        frame.render.process(frameData)
        frameData.isProcessing = false
    }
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
