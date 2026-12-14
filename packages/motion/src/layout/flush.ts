import { GroupAnimation } from "../animation/GroupAnimation"
import {
    commitNodes,
    LayoutOwner,
    MotionLayoutNode as Node,
    nextFlush,
    snapshot,
} from "./commit"
import { getStack, joinStack, leaveStack } from "./node"
import { disposeNode, getLayoutNode } from "./registry"

/**
 * What a flush needs from a `LayoutAnimationBuilder`.
 */
export interface LayoutJob extends LayoutOwner {
    /** The elements (or document) whose tracked elements animate. */
    roots_: Array<Element | Document>
    updateDom: () => any
    done_: (controls: GroupAnimation, error?: unknown) => void
}

const selector = "[data-layout],[data-layout-id]"

/**
 * Reads the node options from its data attributes.
 */
const readOptions = (node: Node) => {
    const { element_: element } = node
    const id = element.getAttribute("data-layout-id") || undefined
    if (id !== node.layoutId_) {
        leaveStack(node)
        node.layoutId_ = id
    }
    node.type_ = element.getAttribute("data-layout") || undefined
}

/**
 * Collects the tracked elements of a job's scope in document order (the
 * scope root included), once per phase of a flush. Elements put back in
 * the document to fade out are left out.
 */
const collect = (
    job: LayoutJob,
    list: Node[],
    id: number,
    after?: boolean
) => {
    const visit = (element: Element) => {
        const node = getLayoutNode(element as HTMLElement)
        if (node.exit_) return
        if (after ? node.found_ !== id : node.seen_ !== id) {
            if (after) node.found_ = id
            if (node.seen_ !== id) node.owner_ = job
            if (!after) node.seen_ = id
            readOptions(node)
            list.push(node)
        }
    }
    for (const root of job.roots_) {
        ;(root as Element).matches?.(selector) && visit(root as Element)
        root.querySelectorAll(selector).forEach(visit)
    }
}

/**
 * Snapshots nodes before the DOM update (see `snapshot()`). Shared nodes
 * join their stacks in document order, and keep where they are in the
 * document, to be put back there if they fade out once removed.
 */
const snapshotNodes = (nodes: Node[], id: number) => {
    snapshot(nodes, id)
    for (const node of nodes) {
        const { element_: element, layoutId_: layoutId } = node
        node.resume_ = undefined
        if (layoutId) {
            for (const member of [...getStack(layoutId)]) {
                member.element_.isConnected || disposeNode(member)
            }
            joinStack(node)
            node.parentEl_ = element.parentNode
            node.next_ = element.nextSibling
        }
    }
}

/**
 * Runs queued layout animations: every job's elements are snapshotted
 * before any job updates the DOM (so updates that move each other's
 * elements animate from where those were), then all are measured after
 * every update (awaited if one returns a promise) and animated.
 */
export const flushJobs = (jobs: LayoutJob[]) => {
    const finish = (error?: unknown) => {
        for (const job of jobs) {
            job.done_(new GroupAnimation([...job.clocks_]), error)
        }
    }
    if (typeof document === "undefined") {
        jobs.forEach((job) => job.updateDom())
        return finish()
    }
    const id = nextFlush()
    const before: Node[] = []
    for (const job of jobs) collect(job, before, id)
    snapshotNodes(before, id)
    const commit = () => {
        const after: Node[] = []
        for (const job of jobs) collect(job, after, id, true)
        for (const node of after) {
            /**
             * A node that wasn't snapshotted animates from the previous
             * lead of its stack, if it joins one now.
             */
            if (node.snapAt_ !== id) node.resume_ = undefined
            node.mixFrom_ = undefined
            node.blend_ = false
            node.layoutId_ && joinStack(node)
        }
        const removed = before.filter((node) => node.found_ !== id)
        commitNodes(before, after, removed, id, false, true)
        for (const node of removed) node.exit_ || disposeNode(node)
        // The owners' transitions and clocks were for this flush only.
        for (const node of after) node.owner_ = undefined
        finish()
    }
    try {
        const results = jobs.map((job) => job.updateDom())
        results.some((result) => result?.then)
            ? Promise.all(results).then(commit, finish)
            : commit()
    } catch (error) {
        finish(error)
    }
}
