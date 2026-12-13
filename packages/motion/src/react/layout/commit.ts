import {
    getValueTransition,
    inferTransitionType,
} from "../../animation/transition"
import type { KeyframeGenerator } from "../../animation/types"
import { spring } from "../../generators/spring"
import { frame, frameData } from "../../frame"
import { time } from "../../frame/time"
import { activeDrags, elementDragControls } from "../../gestures/drag/controls"
import { grantLayers, releaseLayer } from "../../layout/budget"
import { addTrack, createClock, endFade } from "../../layout/clock"
import { measureNodes, nextFlush } from "../../layout/flush"
import { activate, mapBox, refresh } from "../../layout/frame"
import {
    aspectChanged,
    Axis,
    axes,
    Box,
    boxEquals,
    copyBox,
    createBox,
    joinStack,
    LayoutClock,
    LayoutTrack,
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
    /**
     * How its motion ancestors without a node show its layout (and its
     * snapshot): scale and offset on each axis, from its layout's space to
     * the page.
     */
    shown_?: number[]
    snapShown_?: number[]
    /** Its `layoutRoot`: its children animate relative to it. */
    layoutRoot_?: boolean
    /** A shown element whose `layoutId` changed. */
    switched_?: boolean
    /** Its snapshot is where its projection shows it. */
    live_?: boolean
    /** The node it animates from in the current commit. */
    src_?: Node
    /**
     * Its velocity (px/s) when snapshotted while animating, relative to
     * its parent if `velRel_`: x centre, x size, y centre, y size.
     */
    vel_?: number[]
    velRel_?: boolean
    /**
     * The velocity its spring started with, and the displacement per unit
     * of it (`h_`, last read) that `kick_` reads from `kg_` for its track.
     */
    kv_?: number[]
    kg_?: KeyframeGenerator<number>
    kt_?: LayoutTrack
    h_?: number
    kick_?: (track: LayoutTrack) => number
    /**
     * The nearest dragged motion ancestor without a node, and the centre of
     * its layout, when snapshotted and when measured.
     */
    dragFrom_?: any[]
    dragTo_?: any[]
}

type Node = MotionLayoutNode

/**
 * The layout transition when none is given.
 */
const defaultTransition = { duration: 0.45, ease: [0.4, 0, 0.1, 1] }

/**
 * ω·visualDuration of a spring (2π / 1.2).
 */
const visualPhase = 5.235987755982989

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
 * The translate (px, of a box of `size`) and scale of `ve` on an axis.
 */
const own = (ve: VisualElement, i: number, size: number) => {
    const v: any = ve.latestValues
    return [
        px(v[axes[i]] ?? v[i ? "translateY" : "translateX"], size),
        (v[i ? "scaleY" : "scaleX"] ?? 1) * (v.scale ?? 1),
    ]
}

/**
 * Moves `box` (the layout of an element taken over through its `layoutId`)
 * to where that element was shown, with its translate and scale (around
 * its centre), less those the element taking over shows on top.
 */
const ownTransform = (box: Box, from: VisualElement, to: VisualElement) => {
    for (let i = 0; i < 2; i++) {
        const axis = box[axes[i]]
        const size = length(axis)
        const [t, s] = own(from, i, size)
        const [tt, ts] = own(to, i, size)
        const c = (axis.min + axis.max) / 2 + t - tt
        const half = (size * s) / (ts || 1) / 2
        axis.min = c - half
        axis.max = c + half
    }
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
        let shown: number[] | undefined
        let drag: any[] | undefined
        let searching = true
        for (let ve = node.ve_.parent; ve; ve = ve.parent) {
            const dragging =
                searching && elementDragControls.get(ve)?.isDragging
            if (dragging) searching = false
            if (ve.projection) continue
            let t = found.get(ve)
            t === undefined && found.set(ve, (t = transformOf(ve)))
            if (dragging) {
                /**
                 * Its children move with it: the centre of its layout box
                 * (without its own translate).
                 */
                if (t) drag = [ve, t[0], t[1]]
                else {
                    const { x, y } = ve.measureViewportBox()
                    const root = document.documentElement
                    drag = [
                        ve,
                        (x.min + x.max) / 2 + root.scrollLeft,
                        (y.min + y.max) / 2 + root.scrollTop,
                    ]
                }
            }
            if (t) {
                shown ||= [1, 0, 1, 0]
                for (let i = 0; i < 2; i++) {
                    const axis = box[axes[i]]
                    const s = t[i + 4]
                    axis.min = t[i] + (axis.min - t[i + 2]) / s
                    axis.max = t[i] + (axis.max - t[i + 2]) / s
                    shown[i * 2 + 1] += shown[i * 2] * (t[i + 2] - t[i] * s)
                    shown[i * 2] *= s
                }
            }
        }
        layout ? (node.shown_ = shown) : (node.snapShown_ = shown)
        layout ? (node.dragTo_ = drag) : (node.dragFrom_ = drag)
    }
}

/**
 * The rate (1/s) of a clock's progress at its last frame.
 */
const rateOf = (clock: LayoutClock) => {
    const t = clock.current_
    const a = clock.sample(t - 4).value
    return (clock.sample(t).value - a) * 250
}

/**
 * Stores the velocity of `node`'s centre and size, if it animates on its
 * own, so a spring that interrupts it starts with it.
 */
const snapVelocity = (node: Node, rates: Map<LayoutClock, number>) => {
    const track = node.track_
    node.velRel_ = undefined
    if (!track || track.stopped_ || node.lead_) return
    const clock = track.parent
    let rate = rates.get(clock)
    rate === undefined && rates.set(clock, (rate = rateOf(clock)))
    const rel = (node.velRel_ = !!node.rel_)
    const from = rel ? node.relFrom_ : node.from_
    const to = rel ? node.relTo_ : node.layout_
    const kicked = node.kt_ === track
    const dh = kicked
        ? node.kg_!.velocity!(Math.max(0, clock.current_ - clock.delay_))
        : 0
    const v = node.vel_ || (node.vel_ = [0, 0, 0, 0])
    for (let i = 0; i < 2; i++) {
        const f = from[axes[i]]
        const t = to[axes[i]]
        v[i * 2] =
            ((t.min + t.max - f.min - f.max) / 2) * rate +
            (kicked ? node.kv_![i * 2] * dh : 0)
        v[i * 2 + 1] =
            (length(t) - length(f)) * rate +
            (kicked ? node.kv_![i * 2 + 1] * dh : 0)
    }
}

/**
 * Snapshots the queued nodes, in one pass (before React changes the DOM):
 * a projecting node where it is shown now (so an interrupted animation
 * goes on from there), others by measuring.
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
    const reads: Node[] = []
    const rates = new Map<LayoutClock, number>()
    refresh(nodes)
    for (const node of nodes) {
        node.snapAt_ = id
        snapVelocity(node, rates)
        node.snapShown_ = node.shown_
        node.dragFrom_ = undefined
        ;(node.live_ = node.projecting_)
            ? copyBox(node.snap_, node.target_)
            : reads.push(node)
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
 * Fits the start box to the layout for `layout="position"` (the size
 * snaps), `"size"` (the position snaps), `"x"` and `"y"` (the other axis
 * snaps) and `"preserve-aspect"` (as `"position"` when the aspect ratio
 * changes).
 */
const fitFrom = (from: Box, layout: Box, type?: string) => {
    if (type === "preserve-aspect") {
        if (!aspectChanged(from, layout)) return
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

/**
 * Read once per commit: the media query, and each transition's clock key.
 */
let prefersReduced: boolean | undefined
let clockKeys = /* @__PURE__ */ new Map<any, any>()

const reducesMotion = (props: any) =>
    props.reducedMotion === "always" ||
    (props.reducedMotion === "user" &&
        (prefersReduced ??= !!window.matchMedia?.("(prefers-reduced-motion)")
            .matches))

/**
 * Nodes with equal transitions share a clock, also when each component
 * passes its own object. One with a function (a callback, an easing
 * function) only shares with the same object.
 */
const clockKey = (t: any) => {
    let key = clockKeys.get(t)
    if (key === undefined) {
        try {
            key = JSON.stringify(t, (_, v) => {
                if (typeof v === "function") throw 0
                return v
            })
        } catch (e) {
            key = t
        }
        clockKeys.set(t, key)
    }
    return key
}

/**
 * The transition of a node's layout animation: `transition.layout`, or
 * `transition`. Instant with reduced motion or after
 * `useInstantLayoutTransition()`. `mass: "auto"` gives the node a mass
 * from its size (1 for 100x100) and scales damping with its square root.
 */
const transitionOf = (node: Node, isInstant: boolean): [any, any] => {
    if (isInstant || reducesMotion(node.ve_.getProps()))
        return [0, { type: false }]
    const t = node.transition_
    let key: any = t ? clockKey(t) : 1
    let transition: any =
        (t && getValueTransition(t, "layout")) || defaultTransition
    if (transition.mass === "auto") {
        key = node
        const { layout_: layout } = node
        const mass = clamp(
            0.1,
            10,
            Math.sqrt(length(layout.x) * length(layout.y)) / 100
        )
        let {
            stiffness = 100,
            damping = 10,
            visualDuration,
            bounce,
        } = transition
        /**
         * A `visualDuration` spring becomes the stiffness and damping it
         * has with a mass of 1, so the mass slows it down.
         */
        if (visualDuration && transition.stiffness === undefined) {
            const b = clamp(-0.95, 0.95, bounce ?? 0.25)
            stiffness = (visualPhase / visualDuration) ** 2
            damping = 2 * (b < 0 ? 1 / (1 + b) : 1 - b) * Math.sqrt(stiffness)
        }
        transition = {
            ...transition,
            mass,
            stiffness,
            damping: damping * Math.sqrt(mass),
        }
    }
    return [key, { layout: transition }]
}

/**
 * Whether a layout transition is a spring that starts with the velocity of
 * the animation it interrupts: not one with a duration, or repeated.
 */
const takesVelocity = (t: any) => {
    const type = inferTransitionType(t)
    return (
        (type === "spring" || type === spring) &&
        t.duration === undefined &&
        !t.repeat
    )
}

/**
 * Sets the velocity `node` starts with from the node it animates from
 * (and that one's drag), if any. Velocity relative to a parent only
 * carries to an animation relative to a parent.
 */
const kickFrom = (node: Node, source: Node, rel: boolean) => {
    const v = source.velRel_ === rel ? source.vel_ : undefined
    const kv = node.kv_ || (node.kv_ = [0, 0, 0, 0])
    let moving = false
    for (let i = 0; i < 4; i++) {
        kv[i] = v ? v[i] : 0
        if (source !== node && !(i & 1)) {
            kv[i] += source.ve_.getValue(i ? "y" : "x")?.getVelocity() || 0
        }
        if (kv[i]) moving = true
    }
    return moving
}

/**
 * The displacement per unit of start velocity, this frame, of a node's
 * spring.
 */
const kickOf = (node: Node) => (track: LayoutTrack) =>
    track !== node.kt_
        ? 0
        : track.stopped_
        ? node.h_!
        : (node.h_ = node.kg_!.next(
              Math.max(0, track.parent.current_ - track.parent.delay_)
          ).value)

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
 * the shift of `node`'s layout: they moved with it. Those not animating
 * are shown where they are in their parent, so they move with it.
 */
const shift = (node: Node, flush: number, dx: number, dy: number) => {
    node.children_.forEach((child: Node) => {
        if (child.measuredAt_ === flush) return
        moveBox(child.layout_, dx, dy)
        const anchor = child.anchor_ as any
        if (anchor && !child.lead_ && !child.track_) {
            child.rel_ = true
            relative(child.relTo_, child.layout_, node.layout_, anchor)
            copyBox(child.relFrom_, child.relTo_)
        }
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
    prefersReduced = undefined
    clockKeys = new Map()
    flushSnapshots()
    const flush = current()
    id = 0
    const isInstant = layoutState.instant_
    layoutState.instant_ = false
    const before = snapped
    const mounted = added
    const leavers = left
    left = new Map()
    /**
     * Snapshots of animating nodes are where they are shown now: a render
     * that took frames (a transition) may have snapshotted them earlier.
     */
    const live = before.filter((node) => node.live_)
    const rates = new Map<LayoutClock, number>()
    refresh(live)
    for (const node of live) {
        node.live_ = false
        snapVelocity(node, rates)
        copyBox(node.snap_, node.target_)
    }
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
        /**
         * An instant transition doesn't show the members of a stack at
         * its lead: each stays where it is.
         */
        if (!stack || isInstant) {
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
        const from = node.resume_ as Node | undefined
        if (!from) continue
        node.fade_ = node.hidden_ = 0
        node.mixFrom_ = from
        if (
            !from.gone_ &&
            from.element_.isConnected &&
            from.layoutId_ === node.layoutId_
        ) {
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
        if (node.measuredAt_)
            copyBox(node.old_ || (node.old_ = createBox()), node.layout_)
        else node.old_ = undefined
        node.measuredAt_ = flush
    }
    measure(measured, true)

    for (const node of measured) {
        const old = node.old_
        if (old) {
            shift(
                node,
                flush,
                node.layout_.x.min - old.x.min,
                node.layout_.y.min - old.y.min
            )
        }
    }

    for (const node of after) {
        let source = node.resume_
        while (source && source.snapAt_ !== flush && source !== node) {
            source = source.resume_
        }
        const shared = source && source !== node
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
            continue
        }
        node.src_ = shared ? source : node.snapAt_ === flush ? node : undefined
        const box = shared
            ? source!.snap_
            : node.snapAt_ === flush
            ? node.snap_
            : undefined
        node.hasFrom_ = !!box
        copyBox(node.from_, box || node.layout_)
        if (shared) {
            mapBox(node.from_, (source as Node).snapShown_, node.shown_)
            ownTransform(node.from_, source!.ve_, node.ve_)
        }
        /**
         * It moves with a dragged ancestor (without a node) whose layout
         * moved.
         */
        const df = node.dragFrom_
        const dt = node.dragTo_
        if (!shared && box && df && dt && df[0] === dt[0]) {
            moveBox(node.from_, dt[1] - df[1], dt[2] - df[2])
        }
        box && fitFrom(node.from_, node.layout_, node.type_)
        node.ve_.notify("LayoutMeasure", node.layout_, node.from_)
    }

    /**
     * Dragged elements stay under the pointer: those measured now moved
     * with their layout change above, the others (React may move them
     * without rendering them) move by their layout's shift.
     */
    activeDrags.forEach((controls, ve) =>
        controls.relayout_(ve.projection?.measuredAt_ === flush)
    )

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
    const kickClocks = new Map<any, LayoutClock>()
    const batch: ProjectionNode[] = []
    for (const node of after) {
        if (node.kid_ === flush) continue
        const { parent_: parent, anchor_: anchor, layout_: layout } = node
        const parentMeasured = parent?.measuredAt_ === flush
        const parentDragged =
            parent && elementDragControls.get(parent.ve_)?.isDragging
        /**
         * It animates relative to a parent that is shown moving, or that
         * is (or is relative to) a `layoutRoot`.
         */
        const rel = (node.rel_ = !!(
            !node.lead_ &&
            parent &&
            anchor &&
            (parent.projecting_ ||
                (parentMeasured &&
                    ((parent as Node).layoutRoot_ ||
                        parent.rel_ ||
                        isRunning(parent as Node) ||
                        parentDragged)))
        ))
        if (rel) {
            relative(node.relTo_, layout, parent!.layout_, anchor as any)
            if (node.hasFrom_) {
                /**
                 * It starts where its source was relative to the parent if
                 * the source moved with the parent, otherwise where it was
                 * on the page, relative to where the parent starts.
                 */
                const src = node.src_
                let inside: ProjectionNode | undefined = src
                while (inside && inside !== parent) inside = inside.parent_
                relative(
                    node.relFrom_,
                    node.from_,
                    !parentMeasured
                        ? parent!.target_
                        : parentDragged
                        ? /**
                           * A dragged parent doesn't animate: its children
                           * move with it, from its snapshot as measured.
                           */
                          parent!.snapAt_ === flush
                            ? parent!.snap_
                            : parent!.layout_
                        : inside || !(parent as Node).still_
                        ? parent!.from_
                        : parent!.layout_,
                    anchor as any
                )
                fitFrom(node.relFrom_, node.relTo_, node.type_)
            } else copyBox(node.relFrom_, node.relTo_)
        }
        const start = rel ? node.relFrom_ : node.from_
        const end = rel ? node.relTo_ : layout
        const changed =
            !node.lead_ &&
            !node.still_ &&
            (rel || node.hasFrom_) &&
            !boxEquals(start, end) &&
            !elementDragControls.get(node.ve_)?.isDragging
        node.path_ = node.kt_ = undefined
        if (changed) {
            let [key, transition] = transitionOf(node, isInstant)
            const t = transition.layout
            const path = t?.path
            if (path) {
                node.path_ = path(centreOf(start), centreOf(end))
                node.point_ || (node.point_ = { x: 0, y: 0 })
            }
            /**
             * A spring interrupting a moving node starts with its velocity,
             * and settles closely, so the velocity is gone when it ends.
             */
            const source = node.src_
            const kick =
                t && source && takesVelocity(t) && kickFrom(node, source, rel)
            const group = kick ? kickClocks : clocks
            let clock = group.get(key)
            if (!clock) {
                kick &&
                    (transition = {
                        layout: {
                            restDelta: 1e-3,
                            restSpeed: 1e-3,
                            ...t,
                        },
                    })
                group.set(key, (clock = createClock(transition)))
            }
            const track = addTrack(clock, node)
            if (kick) {
                node.kg_ = spring({
                    ...t,
                    keyframes: [0, 0],
                    velocity: 1,
                    restDelta: 1e-9,
                    restSpeed: 1e-9,
                })
                node.kt_ = track
                node.h_ = 0
                node.kick_ || (node.kick_ = kickOf(node))
            }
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
    const root = document.documentElement
    const { scrollLeft, scrollTop } = root
    for (const node of batch as Node[]) {
        releaseLayer(node)
        let dx = 0
        let dy = 0
        for (let ve = node.ve_.parent; ve; ve = ve.parent) {
            const { x, y } = ve.latestValues as any
            dx += parseFloat(x) || 0
            dy += parseFloat(y) || 0
        }
        /**
         * Nodes in a fixed root are measured without the page scroll.
         */
        let fixed: ProjectionNode | undefined = node
        while (fixed && !fixed.root_) fixed = fixed.parent_
        if (fixed) {
            dx += scrollLeft
            dy += scrollTop
        }
        if (dx || dy) {
            moved.push([node, dx, dy])
            move(node, dx, dy)
        }
    }
    grantLayers(batch, scrollLeft, scrollTop)
    for (const [node, dx, dy] of moved) move(node, -dx, -dy)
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
