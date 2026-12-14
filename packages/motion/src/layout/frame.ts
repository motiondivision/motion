import { cancelFrame, frame } from "../frame"
import { formatValue } from "../render/build/units"
import { isTransformKey } from "../render/node"
import { buildNodeTransform } from "../render/write-style"
import { clamp } from "../utils/clamp"
import { mixNumber as mix } from "../utils/mix-number"
import {
    correctedKeys,
    correctRadius,
    correctShadow,
    mixAngles,
    mixRadius,
} from "./correct"
import { buildTransform } from "../render/build/transform"
import {
    aspectChanged,
    Axis,
    axes,
    Box,
    LayoutTrack,
    length,
    ProjectionNode,
} from "./node"

/**
 * Nodes updated every frame: those with a running track, until one more
 * frame after it ends. Their children and followers update with them.
 */
const active = /* @__PURE__ */ new Set<ProjectionNode>()
const updated: ProjectionNode[] = []
const toWrite: ProjectionNode[] = []
let stamp = 0

export const progressOf = (track?: LayoutTrack) =>
    track ? (track.stopped_ ? track.frozen_ : track.parent.value_.get()) : 1

const centre = (axis: Axis) => (axis.min + axis.max) / 2

/**
 * Moves an axis of a box from the space of one node's layout to another's,
 * given how each is shown on the page (`shown_`: scale and offset on each
 * axis, from transformed ancestors without a node).
 */
const mapAxis = (axis: Axis, i: number, from?: number[], to?: number[]) => {
    if (from) {
        axis.min = axis.min * from[i * 2] + from[i * 2 + 1]
        axis.max = axis.max * from[i * 2] + from[i * 2 + 1]
    }
    if (to) {
        axis.min = (axis.min - to[i * 2 + 1]) / to[i * 2]
        axis.max = (axis.max - to[i * 2 + 1]) / to[i * 2]
    }
}

export const mapBox = (box: Box, from?: number[], to?: number[]) => {
    mapAxis(box.x, 0, from, to)
    mapAxis(box.y, 1, from, to)
}

/**
 * Computes where `node` is shown this frame (`target_`) and the transform
 * that shows it there, given its ancestors' projections. A node moving on
 * its own goes from `from_` to `layout_`; one projected relative to its
 * parent goes from `relFrom_` to `relTo_`, offset by its anchor point in
 * the parent's box; a follower is shown at its lead's box.
 */
const update = (node: ProjectionNode) => {
    if (node.stamp_ === stamp) return
    node.stamp_ = stamp
    const { parent_: parent, lead_: lead, track_: track, rel_: rel } = node
    parent && update(parent)
    lead && update(lead)
    const fromParent = parent?.projecting_
    const p = progressOf(track)
    const projecting = !!(track || fromParent || lead)
    if (projecting !== !!node.projecting_) {
        node.projecting_ = projecting
        /**
         * A transform on the compositor can't show the projection: the
         * element's compositor decides again.
         */
        node.ve_.values.forEach(
            (value: any, key) =>
                isTransformKey(key) && value.animation?.toMainThread_?.()
        )
    }
    const point =
        track && !lead && node.path_ ? node.path_(p, node.point_) : undefined
    /**
     * A spring that started with a velocity (`kv_`: centre and size on each
     * axis, px/s) adds it times its displacement per unit of it (`kick_`).
     */
    const kick: number = (track && !lead && (node as any).kick_?.(track)) || 0
    const kv = (node as any).kv_
    /**
     * A follower animating its position only keeps its own size, at the
     * lead's top left corner.
     */
    const type = lead && node.type_
    const own =
        type === "position" ||
        (type === "preserve-aspect" &&
            aspectChanged(node.layout_, lead!.layout_))

    for (let i = 0; i < 2; i++) {
        const key = axes[i]
        const target = node.target_[key]
        const layout = node.layout_[key]
        const a = node.ax_[key]

        if (lead) {
            const lt = lead.target_[key]
            target.min = lt.min
            target.max = own ? lt.min + length(layout) : lt.max
            /**
             * From the scroll containers above the lead to those above it.
             */
            const from = (lead as any).layoutScroll_
            const to = (node as any).layoutScroll_
            if (from && to) {
                target.min += to[i] - from[i]
                target.max += to[i] - from[i]
            }
            mapAxis(target, i, (lead as any).shown_, (node as any).shown_)
        } else if (rel || track) {
            const from = rel ? node.relFrom_[key] : node.from_[key]
            const to = rel ? node.relTo_[key] : layout
            const pt = rel && parent!.target_[key]
            const base = pt
                ? mix(pt.min, pt.max, (node.anchor_ as any)[key])
                : 0
            const size = Math.max(
                0,
                mix(length(from), length(to), p) +
                    (kick && kick * kv[i * 2 + 1])
            )
            const c =
                base +
                (point ? point[key] : mix(centre(from), centre(to), p)) +
                (kick && kick * kv[i * 2])
            target.min = c - size / 2
            target.max = c + size / 2
        } else {
            target.min = layout.min
            target.max = layout.max
        }

        // The layout box as the ancestors' projections show it
        const pa = fromParent ? parent!.ax_[key] : undefined
        const S = pa ? pa.S_ : 1
        const T = pa ? pa.T_ : 0
        const min = S * layout.min + T
        const max = S * layout.max + T
        const size = max - min
        const s = size > 1e-6 ? length(target) / size : 1
        const origin = (min + max) / 2
        const translate = centre(target) - origin
        a.s_ = s
        a.t_ = translate / (S || 1)
        a.S_ = s * S
        a.T_ = s * T + origin * (1 - s) + translate
    }

    ;(node.projecting_ || node.wrote_) && updated.push(node)
}

const updateTree = (node: ProjectionNode) => {
    if (node.tree_ === stamp) return
    node.tree_ = stamp
    update(node)
    node.children_.size && node.children_.forEach(updateTree)
    node.follows_.size && node.follows_.forEach(updateTree)
}

/**
 * Writes the projections of the nodes updated this frame that no render
 * of their visual element has written yet.
 */
const writeUpdated = () => {
    for (let i = 0; i < toWrite.length; i++) {
        const node = toWrite[i]
        node.written_ === stamp || writeProjection(node)
    }
    toWrite.length = 0
}

const tick = () => {
    stamp++
    active.forEach((node) => {
        updateTree(node)
        if (!node.track_ || node.track_.stopped_) active.delete(node)
    })
    for (let i = 0; i < updated.length; i++) {
        const node = updated[i]
        /**
         * A visual element with transform values of its own writes them
         * in its render, then the projection is written over them.
         */
        ownTransform(node) === undefined
            ? toWrite.push(node)
            : node.ve_.scheduleRender()
    }
    updated.length = 0
    toWrite.length && frame.render(writeUpdated)
    active.size || cancelFrame(tick)
}

/**
 * Brings the boxes that `nodes` are shown at up to date now, outside the
 * frame loop: a clock paused and moved (`time` set) since the last frame
 * is sampled at its time first.
 */
export const refresh = (nodes: ProjectionNode[]) => {
    stamp++
    for (let i = 0; i < nodes.length; i++) {
        const clock = nodes[i].track_?.parent
        clock?.state === "paused" && clock.sample?.(clock.current_)
    }
    for (let i = 0; i < nodes.length; i++) update(nodes[i])
    updated.length = 0
}

/**
 * Updates `node` (and its subtree) in the next frame, and every frame while
 * its track runs.
 */
export const activate = (node: ProjectionNode) => {
    active.add(node)
    frame.preRender(tick, true)
}

export const deactivate = (node: ProjectionNode) => active.delete(node)

const round = (v: number, precision: number) =>
    Math.round(v * precision) / precision

/**
 * A scale, unrounded (rounding moves the edges of big boxes), but 1 when
 * it only differs from 1 by float noise.
 */
const unit = (s: number) => (Math.abs(s - 1) < 1e-12 ? 1 : s)

const fadeIn = (p: number) => {
    p = clamp(0, 1, p * 2)
    return Math.sqrt(1 - (1 - p) * (1 - p))
}

const fadeOut = (p: number) => 1 - clamp(0, 1, (p - 0.5) / 0.45)

/**
 * The element's own transform, from its visual element's values, without
 * its `transformTemplate`: "" for an identity, undefined without transform
 * values.
 */
const ownTransform = (node: ProjectionNode) => {
    const { node_: renderNode, latestValues } = node.ve_
    for (const key in latestValues) {
        if (isTransformKey(key)) {
            const { owner_: owner, shown_: shown } = renderNode
            renderNode.owner_ = undefined
            const own = buildNodeTransform(renderNode)
            renderNode.owner_ = owner
            renderNode.shown_ = shown
            return !own || own === "none" ? "" : own
        }
    }
}

/**
 * The transform written while `node` is measured: "none", or what its
 * `transformTemplate` makes of no transform.
 */
export const resetTransform = (node: ProjectionNode) =>
    node.ve_.transform_("none", "") || "none"

const setIfChanged = (style: any, key: string, value: string) => {
    style[key] !== value && (style[key] = value)
}

const own = (latest: any, key: string) =>
    latest[key] === undefined ? "" : formatValue(key, latest[key])

/**
 * Writes the projection styles of a node: its transform (the projection,
 * then the element's own transform, through its `transformTemplate`),
 * `will-change` while it holds a layer, crossfade opacity, `visibility`
 * and `pointer-events` for followers, and the scale correction of
 * `borderRadius` and `boxShadow` values (blended from the node a shared
 * animation starts from). Unchanged styles aren't written again. Once it
 * stops projecting, the element's own values are written back.
 */
export const writeProjection = (node: ProjectionNode) => {
    const { ve_: ve } = node
    node.written_ = stamp
    const style = node.style_
    const latest = ve.latestValues as any

    if (!node.projecting_) {
        if (node.wrote_) {
            node.wrote_ = false
            const t = ownTransform(node)
            style.transform = ve.transform_(t || "none", t || "") || "none"
            if (node.willChange_) {
                node.willChange_ = false
                style.willChange = ""
            }
            if (node.hid_ || latest.visibility !== undefined) {
                node.hid_ = false
                setIfChanged(style, "visibility", own(latest, "visibility"))
            }
            if (node.pe_) {
                node.pe_ = false
                style.pointerEvents = own(latest, "pointerEvents")
            }
            if (node.opacity_) {
                node.opacity_ = false
                style.opacity = own(latest, "opacity")
            }
            for (let i = 0; i < correctedKeys.length; i++) {
                const key = correctedKeys[i]
                if (latest[key] !== undefined || node.radii_ & (1 << i)) {
                    style[key] = own(latest, key)
                }
            }
            node.radii_ = 0
        }
        return
    }
    node.wrote_ = true

    const { x, y } = node.ax_
    const tx = round(x.t_, 1e8)
    const ty = round(y.t_, 1e8)
    const sx = unit(x.s_)
    const sy = unit(y.s_)
    const scaled = sx !== 1 || sy !== 1
    /**
     * The element's own transform goes between the projection's translate
     * and scale: its translate is in page px, and it rotates and skews the
     * box at the size it is shown at, not stretched by the scale.
     */
    const { fade_: fade, hidden_: hidden, lead_: follows } = node
    const lead = follows || node
    const from = lead.mixFrom_
    const p = progressOf(lead.track_)
    const values = lead.ve_.latestValues as any
    const fromValues =
        from && from !== lead && p < 1
            ? (from.ve_.latestValues as any)
            : undefined
    let t = ownTransform(node)
    /**
     * In a shared animation, it shows the lead's transform with the
     * rotations and skews blended from the element taken over.
     */
    if (fromValues) {
        const mixed = { ...values }
        if (mixAngles(mixed, fromValues, values, p)) {
            t = buildTransform(mixed)
            t === "none" && (t = "")
        }
    }
    const transform = (
        (tx || ty ? "translate(" + tx + "px, " + ty + "px) " : "") +
        (t ? t + " " : "") +
        (scaled ? "scale(" + sx + ", " + sy + ")" : "")
    ).trim()
    style.transform = ve.transform_(transform || "none", transform) || "none"

    const layer = !!node.layer_
    if (layer !== !!node.willChange_) {
        node.willChange_ = layer
        style.willChange = layer ? "transform" : ""
    }

    const base = +(latest.opacity ?? 1)
    let opacity: number | undefined
    if (hidden === 1) opacity = 0
    else if (fade) {
        opacity =
            fade === 1
                ? base * fadeIn(progressOf(node.fadeTrack_))
                : base * fadeOut(progressOf(lead.fadeTrack_))
    } else if (node.blend_ && from && lead.track_) {
        opacity = mix(+(from.ve_.latestValues.opacity ?? 1), base, p)
    }
    if (opacity !== undefined) {
        setIfChanged(style, "opacity", String(opacity))
        node.opacity_ = true
    } else if (node.opacity_) {
        node.opacity_ = false
        style.opacity = own(latest, "opacity")
    }

    if (hidden === 2 || node.hid_ || latest.visibility !== undefined) {
        node.hid_ = hidden === 2
        setIfChanged(style, "visibility", hidden === 2 ? "hidden" : "")
    }

    if (follows) {
        node.pe_ = true
        setIfChanged(style, "pointerEvents", "none")
    } else if (node.pe_) {
        node.pe_ = false
        style.pointerEvents = own(latest, "pointerEvents")
    }

    if (hidden === 2) return
    const { target_: target, layout_: layout } = node
    const width = length(target.x)
    const height = length(target.y)
    for (let i = 0; i < correctedKeys.length; i++) {
        const key = correctedKeys[i]
        let value = values[key]
        const start = fromValues?.[key]
        if (i < 5 && fromValues && (start ?? value) !== undefined) {
            value = mixRadius(start, value, p)
        }
        if (value === undefined) continue
        const corrected =
            i < 5
                ? correctRadius(key, value, width, height)
                : correctShadow(
                      value,
                      width / (length(layout.x) || 1),
                      height / (length(layout.y) || 1)
                  )
        if (corrected !== undefined) {
            style[key] = corrected
            node.radii_ |= 1 << i
        }
    }
}
