/**
 * Test-only: the projection node API of Motion 15 (`framer-motion/projection`:
 * HTMLProjectionNode, HTMLVisualElement, nodeGroup...) on top of this
 * package's layout core, so Motion 15's projection test pages
 * (dev/html/public/projection) run against it (its unit tests run through
 * ./unit.ts). It is not part
 * of the package: nothing in src imports it and it is not in "exports".
 *
 * A node's update runs through the one layout commit path (layout/commit):
 * `willUpdate()` snapshots it, `root.didUpdate()` commits every node
 * snapshotted, mounted or unmounted since the last commit, as a motion
 * component's would. The "didUpdate" listeners are told of each node's
 * layout change as it is measured, before its animation starts:
 *
 * - `startAnimation(transition)` animates it with `transition`
 * - `setAnimationOrigin()` alone keeps it at its origin (progress 0)
 * - neither: it takes its new layout at once.
 */
import { frame, frameData } from "../../src/frame"
import {
    commitNodes,
    MotionLayoutNode,
    nextFlush,
    snapshot,
    take,
} from "../../src/layout/commit"
import { writeProjection } from "../../src/layout/frame"
import {
    Box,
    boxEquals,
    getStack,
    joinStack,
    leaveStack,
    ProjectionNode,
    setLead,
} from "../../src/layout/node"
import { disposeNode, findParent, layoutNodes } from "../../src/layout/registry"
import { HTMLVisualElement as BaseVisualElement } from "../../src/render/HTMLVisualElement"
import { recordStats, statsBuffer } from "../../src/stats"
import { mixNumber as mix } from "../../src/utils/mix-number"

export { frame, frameData, mix, recordStats, statsBuffer }

/**
 * Scale correction of border radius and box shadow is built in.
 */
export const addScaleCorrector = (_correctors: any) => {}
export const correctBorderRadius = {}
export const correctBoxShadow = {}

interface Node extends MotionLayoutNode {
    adapter_?: HTMLProjectionNode
    promoted_?: boolean
}

/**
 * A visual element whose renders write every value it holds: the pages set
 * `latestValues` directly.
 */
export class HTMLVisualElement extends BaseVisualElement {
    constructor(options: any) {
        super({ ...options, props: options.props || {} })
    }

    scheduleRender() {
        for (const key in this.latestValues) this.node_.mark_(key)
        super.scheduleRender()
    }
}

const instant = { type: false }
/** Held at its origin for the length of any test. */
const frozen = { duration: 1e6, ease: () => 0 }

let flushId = 0
let snapped: Node[] = []
let added: Node[] = []
let leaving: Node[] = []
let blocked = false
const live = new Set<Node>()

const current = () => flushId || (flushId = nextFlush())

/**
 * Commits every node snapshotted, mounted or unmounted since the last
 * commit, then writes their projections (as a motion component's commit
 * does, so a check right after sees them).
 */
const commit = () => {
    const flush = current()
    flushId = 0
    const before = snapped
    const mounted = added
    const candidates = leaving
    snapped = []
    added = []
    leaving = []
    const after: Node[] = []
    const removed: Node[] = []
    for (const list of [before, mounted, candidates]) {
        for (const node of list) {
            if (node.element_.isConnected && !node.gone_) {
                list !== candidates && take(after, node, flush)
            } else if (node.out_ !== flush && !node.gone_) {
                node.out_ = flush
                removed.push(node)
            }
        }
    }
    for (const node of after) {
        node.mixFrom_ = undefined
        node.blend_ = false
        if (!node.promoted_) node.resume_ = undefined
        node.promoted_ = false
        node.layoutId_ && joinStack(node)
    }
    commitNodes(before, after, removed, flush)
    for (const node of removed) {
        node.gone_ = true
        live.delete(node)
        disposeNode(node)
    }
    blocked = false
    if (!frameData.isProcessing) {
        frameData.isProcessing = true
        frame.update.process(frameData)
        frame.preRender.process(frameData)
        frame.render.process(frameData)
        frameData.isProcessing = false
    }
}

const root = {
    didUpdate: commit,
    /**
     * The next update doesn't animate: every node takes its new layout at
     * once (stacks still settle).
     */
    blockUpdate: () => (blocked = true),
    unblockUpdate: () => (blocked = false),
}

/**
 * Gives the node its options.
 */
const apply = (adapter: HTMLProjectionNode) => {
    const node = adapter.node_!
    const { layout, layoutId, layoutScroll, layoutRoot, crossfade } =
        adapter.options
    node.type_ = typeof layout === "string" ? layout : undefined
    node.crossfade_ = crossfade
    node.scroll_ = layoutScroll
    node.layoutRoot_ = !!layoutRoot
    node.root_ =
        node.layoutRoot_ ||
        (layoutScroll && getComputedStyle(node.element_).position === "fixed")
    node.still_ = node.layoutRoot_ || (!layout && !layoutId)
    if (layoutId !== node.layoutId_) {
        leaveStack(node)
        setLead(node)
        node.follows_.forEach((follow) => setLead(follow))
        node.layoutId_ = layoutId
    }
}

/**
 * Tells the node's "didUpdate" listeners of its layout change, and picks
 * its transition from what they ask for.
 */
const measured = (adapter: HTMLProjectionNode, layout: Box, from: Box) => {
    const node = adapter.node_!
    adapter.origin_ = false
    adapter.transition_ = undefined
    const hasLayoutChanged = !!node.hasFrom_ && !boxEquals(layout, from)
    for (const listener of adapter.listeners_.didUpdate || []) {
        listener({
            layout,
            snapshot: from,
            delta: {},
            hasLayoutChanged,
            hasRelativeLayoutChanged: hasLayoutChanged,
        })
    }
    node.transition_ = blocked
        ? instant
        : adapter.transition_ ?? (adapter.origin_ ? frozen : instant)
}

export class HTMLProjectionNode {
    latestValues: any
    parent?: HTMLProjectionNode
    options: any = {}
    root = root
    instance?: HTMLElement
    node_?: Node
    listeners_: Record<string, Function[]> = {}
    origin_?: boolean
    transition_?: any
    resumingFrom?: HTMLProjectionNode
    pendingAnimation?: any

    constructor(latestValues: any = {}, parent?: HTMLProjectionNode) {
        this.latestValues = latestValues
        this.parent = parent
    }

    setOptions(options: any) {
        this.options = { ...this.options, ...options }
        this.node_ && apply(this)
    }

    mount(element: HTMLElement) {
        const ve: any =
            this.options.visualElement ||
            new HTMLVisualElement({
                visualState: { latestValues: this.latestValues },
            })
        ve.current || ve.mount(element)
        const node: Node = new ProjectionNode(
            element,
            ve,
            ve.on("Render", () => writeProjection(node))
        )
        node.adapter_ = this
        this.node_ = node
        this.instance = element
        layoutNodes.set(element, node)
        /**
         * The pages set `visualElement.projection` to this adapter: the
         * layout core reads the node.
         */
        Object.defineProperty(ve, "projection", {
            configurable: true,
            get: () => (node.gone_ ? undefined : node),
            set: () => {},
        })
        ve.on("LayoutMeasure", (layout: Box, from: Box) =>
            measured(this, layout, from)
        )
        apply(this)
        /**
         * It is part of the tree at once (a snapshot resets the transforms
         * of its ancestors), as are nodes already mounted inside it.
         */
        live.add(node)
        live.forEach(findParent)
        /**
         * It joins its `layoutId`'s stack as it mounts, as Motion 15's
         * nodes do: it animates from the lead it replaces even if that
         * one is removed before the update.
         */
        if (node.layoutId_) {
            joinStack(node)
            node.promoted_ = true
        }
        current()
        added.push(node)
        /**
         * Measured in the next update, or after the current task if none
         * comes, as a motion component's mount is.
         */
        queueMicrotask(() => added.includes(node) && commit())
    }

    unmount() {
        const node = this.node_
        if (!node || node.gone_) return
        current()
        leaving.push(node)
    }

    willUpdate() {
        const node = this.node_
        if (!node || node.gone_ || !node.element_.isConnected) return
        const flush = current()
        if (node.snapAt_ !== flush) {
            snapshot([node], flush)
            snapped.push(node)
            for (let a = node.parent_ as Node | undefined; a; a = a.parent_)
                a.layoutRoot_ && a.adapter_?.willUpdate()
        }
    }

    /**
     * Makes the node the lead of its `layoutId`: it animates from the
     * previous lead.
     */
    promote(_options?: any) {
        const node = this.node_
        const id = node?.layoutId_
        if (!id) return
        const stack = getStack(id)
        const lead = stack[stack.length - 1]
        if (lead === node) return
        const index = stack.indexOf(node)
        index > -1 && stack.splice(index, 1)
        stack.push(node)
        node.resume_ = lead
        node.promoted_ = true
        current()
        added.push(node)
    }

    addEventListener(name: string, listener: Function) {
        ;(this.listeners_[name] ||= []).push(listener)
        return () => {
            const list = this.listeners_[name]
            list.splice(list.indexOf(listener), 1)
        }
    }

    setAnimationOrigin(_delta?: any) {
        this.origin_ = true
    }

    startAnimation(transition: any) {
        this.transition_ = transition
    }

    get currentAnimation() {
        const track = this.node_?.track_
        return track && !track.stopped_ ? track : undefined
    }

    get resumeFrom() {
        return (this.node_?.resume_ as Node | undefined)?.adapter_
    }

    isLead() {
        const id = this.node_?.layoutId_
        const stack = id ? getStack(id) : []
        return stack[stack.length - 1] === this.node_
    }
}

/**
 * Nodes that update together: one told it will update tells the others.
 */
export const nodeGroup = () => {
    const nodes = new Set<HTMLProjectionNode>()
    return {
        add: (node: HTMLProjectionNode) => {
            nodes.add(node)
            const willUpdate = node.willUpdate
            node.willUpdate = () => nodes.forEach((n) => willUpdate.call(n))
        },
        remove: (node: HTMLProjectionNode) => nodes.delete(node),
        dirty: () => nodes.forEach((node) => node.willUpdate()),
    }
}
