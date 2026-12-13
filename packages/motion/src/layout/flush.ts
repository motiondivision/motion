import { GroupAnimation } from "../animation/GroupAnimation"
import { getValueTransition } from "../animation/transition"
import { clamp } from "../utils/clamp"
import { mixNumber as mix } from "../utils/mix-number"
import { grantLayers, releaseLayer } from "./budget"
import { addTrack, createClock, endFade } from "./clock"
import { activate, refresh, resetTransform } from "./frame"
import {
    aspectChanged,
    Axis,
    axes,
    Box,
    boxEquals,
    copyBox,
    getStack,
    joinStack,
    LayoutClock,
    leaveStack,
    length,
    ProjectionNode,
    setLead,
    stacks,
} from "./node"
import { disposeNode, findParent, getLayoutNode } from "./registry"

/**
 * The owner of the nodes a flush starts: the transitions it gives them,
 * and the clocks they start on (an `animateLayout()` call).
 */
export interface LayoutOwner {
    defaultOptions?: any
    shared_: Record<string, any>
    clocks_: Set<LayoutClock>
}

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

let flushId = 0
let scrollX = 0
let scrollY = 0
let measureStamp = 0

/**
 * A new flush id: nodes snapshotted and measured with the same id belong
 * to one layout update.
 */
export const nextFlush = () => ++flushId

/**
 * Reads the node options from its data attributes.
 */
const readOptions = (node: ProjectionNode) => {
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
    list: ProjectionNode[],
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
 * Whether an element shows a transform (inline, animated or from a
 * stylesheet), read before any write of a pass.
 */
const hasTransform = (node: ProjectionNode) =>
    node.ve_.node_?.waapi_ ||
    !/^(none)?$/.test(getComputedStyle(node.element_).transform)

const setAxis = (axis: Axis, min: number, max: number, offset: number) => {
    axis.min = min + offset
    axis.max = max + offset
}

/**
 * Measures nodes in one pass, with no read between two writes: the
 * transform of every node (and of every ancestor node with one) is reset
 * ("none", or its `transformTemplate` of none), then the page scroll, the
 * scroll offsets of scroll containers (`scroll_`) and every box are read,
 * through the visual element's `measureViewportBox()` (into `layout_`, or
 * `snap_`), then the transforms are put back.
 *
 * Boxes are in page coordinates, with the offsets of the scroll
 * containers above the node added, so scrolling doesn't move them. A fixed
 * root (`root_`) and its subtree are measured without the page scroll.
 */
export const measureNodes = (nodes: ProjectionNode[], layout?: boolean) => {
    const stamp = ++measureStamp
    const reset: ProjectionNode[] = []
    const scrolls: ProjectionNode[] = []
    for (const node of nodes) {
        node.measure_ = stamp
        /**
         * Only an element that shows a transform is reset (a write makes
         * the browser compute styles again at the next read, once per
         * call), or one measured by an override of `measureViewportBox`,
         * which looks for a transform of "none".
         */
        ;(hasTransform(node) ||
            node.ve_.hasOwnProperty("measureViewportBox")) &&
            reset.push(node)
        node.scroll_ && scrolls.push(node)
    }
    for (const node of nodes) {
        let ancestor = node.parent_
        while (ancestor && ancestor.measure_ !== stamp) {
            ancestor.measure_ = stamp
            hasTransform(ancestor) && reset.push(ancestor)
            ancestor.scroll_ && scrolls.push(ancestor)
            ancestor = ancestor.parent_
        }
    }
    for (const node of reset) {
        /**
         * A transform on the compositor would show over the reset one:
         * its animations carry on on the main thread.
         */
        const renderNode = node.ve_.node_
        renderNode?.waapi_ && renderNode.handOff_?.()
        const { style } = node.element_
        node.saved_ = style.transform
        style.transform = resetTransform(node)
    }
    const root = document.documentElement
    scrollX = root.scrollLeft || document.body?.scrollLeft || 0
    scrollY = root.scrollTop || document.body?.scrollTop || 0
    for (const node of scrolls) {
        node.sx_ = node.element_.scrollLeft
        node.sy_ = node.element_.scrollTop
    }
    for (const node of nodes) {
        let ox = scrollX
        let oy = scrollY
        let fixed = node.root_
        for (let a = node.parent_; a && !fixed; a = a.parent_) {
            if (a.scroll_) {
                ox += a.sx_
                oy += a.sy_
            }
            fixed = a.root_
        }
        if (fixed) {
            ox -= scrollX
            oy -= scrollY
        }
        const { x, y } = node.ve_.measureViewportBox()
        const box = layout ? node.layout_ : node.snap_
        setAxis(box.x, x.min, x.max, ox)
        setAxis(box.y, y.min, y.max, oy)
    }
    for (const node of reset) node.element_.style.transform = node.saved_
}

/**
 * Snapshots nodes before the DOM update: a projecting node from where it
 * is shown now (so an interrupted animation goes on from there), others
 * by measuring. Shared nodes join their stacks in document order.
 */
export const snapshotNodes = (nodes: ProjectionNode[], id: number) => {
    const measure: ProjectionNode[] = []
    refresh(nodes)
    for (const node of nodes) {
        const { element_: element, layoutId_: layoutId } = node
        node.resume_ = undefined
        node.snapAt_ = id
        if (layoutId) {
            for (const member of [...getStack(layoutId)]) {
                member.element_.isConnected || disposeNode(member)
            }
            joinStack(node)
            node.parentEl_ = element.parentNode
            node.next_ = element.nextSibling
        }
        node.projecting_
            ? copyBox(node.snap_, node.target_)
            : measure.push(node)
    }
    measureNodes(measure)
}

/**
 * Fits the start box to the layout box for `data-layout` "position" (keep
 * the layout's size), "size" (keep the layout's position) and
 * "preserve-aspect" (as "position" when the aspect ratio changes, so the
 * element is never stretched; both when it barely does).
 */
const fitFrom = (from: Box, layout: Box, type?: string) => {
    if (
        type === "preserve-aspect"
            ? !aspectChanged(from, layout)
            : type !== "position" && type !== "size"
    ) {
        return
    }
    for (const key of axes) {
        const f = from[key]
        const l = layout[key]
        if (type === "size") {
            f.max = l.min + length(f)
            f.min = l.min
        } else f.max = f.min + length(l)
    }
}

/**
 * Whether a node or its ancestors crossfade, so it doesn't need to.
 */
const fades = (node?: ProjectionNode): unknown =>
    node && (node.fade_ || fades(node.parent_))

/**
 * The transition a node animates with: its own, its owner's for its
 * `layoutId`, or its owner's default. `mass: "auto"` gives each node a mass
 * from its size (1 for 100x100, proportional to the square root of the
 * area) and scales damping with its square root, so big elements move
 * with more weight but bounce the same.
 */
const transitionOf = (node: ProjectionNode) => {
    const owner = node.owner_ as LayoutOwner | undefined
    let transition =
        node.transition_ ??
        (node.layoutId_ && owner?.shared_[node.layoutId_]) ??
        owner?.defaultOptions ??
        {}
    const value: any = getValueTransition(transition, "layout")
    if (value?.mass === "auto") {
        const { layout_: layout } = node
        const mass = clamp(
            0.1,
            10,
            Math.sqrt(length(layout.x) * length(layout.y)) / 100
        )
        transition = {
            ...value,
            mass,
            damping: value.damping && value.damping * Math.sqrt(mass),
        }
    }
    return transition
}

const centreOf = (box: Box) => ({
    x: (box.x.min + box.x.max) / 2,
    y: (box.y.min + box.y.max) / 2,
})

/**
 * After the DOM update: settles shared stacks for `after`, the nodes in
 * the document now (new nodes lead and animate from the previous lead,
 * which fades out if it is still shown), measures every node in one pass
 * and starts the animations of the nodes that changed. Nodes of `before`
 * missing from `after` leave their stacks and are disposed of.
 *
 * With `reinsert`, a removed lead that an element shown before replaces
 * is put back where it was to fade out, and removed at the end (there is
 * no other way to keep it in the document). Nodes that start in this
 * flush with the same transition share one clock.
 */
export const commitNodes = (
    after: ProjectionNode[],
    before: ProjectionNode[],
    id: number,
    reinsert?: boolean
) => {
    for (const node of after) {
        node.found_ = id
        if (node.snapAt_ !== id) node.resume_ = undefined
        node.mixFrom_ = undefined
        node.blend_ = false
        node.layoutId_ && joinStack(node)
    }

    const removed = before.filter((node) => node.found_ !== id)
    for (const node of removed) {
        const stack = node.layoutId_ && stacks.get(node.layoutId_)
        if (!stack) continue
        const wasLead = stack[stack.length - 1] === node
        leaveStack(node)
        const lead = wasLead && stack[stack.length - 1]
        if (lead && !lead.resume_) {
            /**
             * The lead was removed and an element that was shown before
             * leads again: it fades in while the old lead, put back where
             * it was, fades out.
             */
            lead.resume_ = node
            const parent = node.parentEl_
            if (reinsert && lead.snapAt_ === id && parent?.isConnected) {
                const next = node.next_
                parent.insertBefore(
                    node.element_,
                    next?.parentNode === parent ? next : null
                )
                node.exit_ = true
                node.found_ = id
                setLead(node, lead)
                after.push(node)
            }
        }
    }

    for (const node of after) findParent(node)

    for (const node of after) {
        const id = node.layoutId_
        const stack = id && !node.exit_ && stacks.get(id)
        if (!stack) continue
        const lead = stack[stack.length - 1]
        if (node !== lead) {
            setLead(node, lead)
            releaseLayer(node)
            continue
        }
        setLead(node)
        const from = node.resume_
        if (!from) continue
        node.fade_ = node.hidden_ = 0
        node.mixFrom_ = from
        if (from.element_.isConnected) {
            setLead(from, node)
            releaseLayer(from)
            from.fade_ = 0
            from.hidden_ = node.crossfade_ === false ? 2 : 0
            if (node.crossfade_ !== false && !fades(node) && !fades(from)) {
                node.fade_ = 1
                from.fade_ = 2
            }
        } else node.blend_ = true
    }

    for (const node of after) node.measuredAt_ = id
    measureNodes(after, true)

    for (const node of after) {
        let source = node.resume_
        while (source && source.snapAt_ !== id && source !== node) {
            source = source.resume_
        }
        const box =
            source && source !== node
                ? source.snap_
                : node.snapAt_ === id
                ? node.snap_
                : undefined
        node.hasFrom_ = !!box
        copyBox(node.from_, box || node.layout_)
        box && fitFrom(node.from_, node.layout_, node.type_)
        node.ve_.notify("LayoutMeasure", node.layout_, node.from_)
    }

    const clocks = new Map<any, LayoutClock>()
    const batch: ProjectionNode[] = []
    for (const node of after) {
        const { parent_: parent, anchor_: anchor, layout_: layout } = node
        const rel = (node.rel_ = !!(
            !node.lead_ &&
            parent &&
            anchor &&
            parent.measuredAt_ === id
        ))
        if (rel) {
            for (const key of axes) {
                const pl = parent!.layout_[key]
                const pf = parent!.from_[key]
                const to = node.relTo_[key]
                const from = node.relFrom_[key]
                const offset = mix(pl.min, pl.max, anchor[key])
                to.min = layout[key].min - offset
                to.max = layout[key].max - offset
                if (node.hasFrom_) {
                    const fromOffset = mix(pf.min, pf.max, anchor[key])
                    from.min = node.from_[key].min - fromOffset
                    from.max = node.from_[key].max - fromOffset
                } else {
                    from.min = to.min
                    from.max = to.max
                }
            }
        }
        const start = rel ? node.relFrom_ : node.from_
        const end = rel ? node.relTo_ : layout
        const changed =
            !node.lead_ &&
            (rel
                ? !boxEquals(start, end)
                : node.hasFrom_ && !boxEquals(start, end))
        node.path_ = undefined
        if (changed) {
            const transition = transitionOf(node)
            const path = getValueTransition(transition, "layout")?.path
            if (path) {
                node.path_ = path(centreOf(start), centreOf(end))
                node.point_ || (node.point_ = { x: 0, y: 0 })
            }
            let clock = clocks.get(transition)
            if (!clock)
                clocks.set(transition, (clock = createClock(transition)))
            ;(node.owner_ as LayoutOwner | undefined)?.clocks_.add(clock)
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

    grantLayers(batch, scrollX, scrollY)
    for (const node of removed) node.exit_ || disposeNode(node)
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
    const before: ProjectionNode[] = []
    for (const job of jobs) collect(job, before, id)
    snapshotNodes(before, id)
    const commit = () => {
        const after: ProjectionNode[] = []
        for (const job of jobs) collect(job, after, id, true)
        commitNodes(after, before, id, true)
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
