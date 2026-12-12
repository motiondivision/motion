import { cancelFrame, frame } from "../frame"
import { formatValue } from "../render/build/units"
import { isTransformKey } from "../render/node"
import { buildNodeTransform } from "../render/write-style"
import { clamp } from "../utils/clamp"
import { mixNumber as mix } from "../utils/mix-number"
import { correctedKeys, correctRadius, correctShadow } from "./correct"
import { axes, LayoutTrack, length, ProjectionNode } from "./node"

/**
 * Nodes updated every frame: those with a running track, until one more
 * frame after it ends. Their children and followers update with them.
 */
const active = /* @__PURE__ */ new Set<ProjectionNode>()
const updated: ProjectionNode[] = []
let stamp = 0

export const progressOf = (track?: LayoutTrack) =>
    track ? (track.stopped_ ? track.frozen_ : track.parent.value_.get()) : 1

/**
 * Computes where `node` is shown this frame (`target_`) and the transform
 * that shows it there, given its ancestors' projections.
 */
const update = (node: ProjectionNode) => {
    if (node.stamp_ === stamp) return
    node.stamp_ = stamp
    const { parent_: parent, lead_: lead, track_: track } = node
    parent && update(parent)
    lead && update(lead)
    const fromParent = parent?.projecting_
    const p = progressOf(track)
    node.projecting_ = !!(track || fromParent || lead)

    for (let i = 0; i < 2; i++) {
        const key = axes[i]
        const target = node.target_[key]
        const layout = node.layout_[key]
        const a = node.ax_[key]

        if (lead) {
            target.min = lead.target_[key].min
            target.max = lead.target_[key].max
        } else if (node.rel_) {
            const from = node.relFrom_[key]
            const to = node.relTo_[key]
            const pt = parent!.target_[key]
            const anchor = mix(pt.min, pt.max, (node.anchor_ as any)[key])
            target.min = anchor + mix(from.min, to.min, p)
            target.max = anchor + mix(from.max, to.max, p)
        } else if (track) {
            const from = node.from_[key]
            target.min = mix(from.min, layout.min, p)
            target.max = mix(from.max, layout.max, p)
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
        const translate = (target.min + target.max) / 2 - origin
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
    node.children_.forEach(updateTree)
    node.follows_.forEach(updateTree)
}

const tick = () => {
    stamp++
    active.forEach((node) => {
        updateTree(node)
        if (!node.track_ || node.track_.stopped_) active.delete(node)
    })
    for (let i = 0; i < updated.length; i++) updated[i].ve_.scheduleRender()
    updated.length = 0
    active.size || cancelFrame(tick)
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

const fadeIn = (p: number) => {
    p = clamp(0, 1, p * 2)
    return Math.sqrt(1 - (1 - p) * (1 - p))
}

const fadeOut = (p: number) => 1 - clamp(0, 1, (p - 0.5) / 0.45)

/**
 * The element's own transform (from its visual element's values), if any.
 */
const ownTransform = (node: ProjectionNode) => {
    const { ve_: ve } = node
    for (const key in ve.latestValues) {
        if (isTransformKey(key)) {
            const own = buildNodeTransform(ve.node_)
            return own === "none" ? "" : own
        }
    }
    return ""
}

const restoreOpacity = (node: ProjectionNode, style: CSSStyleDeclaration) => {
    if (node.opacity_) {
        node.opacity_ = false
        const { opacity } = node.ve_.latestValues
        style.opacity = opacity === undefined ? "" : String(opacity)
    }
}

/**
 * Writes the projection styles of a node: its transform (the projection,
 * then the element's own transform), `will-change` while it holds a
 * layer, crossfade opacity, `visibility` for a hidden follower, and the
 * scale correction of `borderRadius` and `boxShadow` values. Once it stops
 * projecting, the element's own values are written back.
 */
export const writeProjection = (node: ProjectionNode) => {
    const { style } = node.element_
    if (!node.projecting_) {
        if (node.wrote_) {
            node.wrote_ = false
            style.transform = ownTransform(node) || "none"
            if (node.willChange_) {
                node.willChange_ = false
                style.willChange = ""
            }
            style.visibility = node.visibility_
            restoreOpacity(node, style)
            const latest = node.ve_.latestValues as any
            for (const key of correctedKeys) {
                latest[key] !== undefined &&
                    ((style as any)[key] = formatValue(key, latest[key]))
            }
        }
        return
    }

    if (!node.wrote_) {
        node.wrote_ = true
        node.visibility_ = style.visibility
    }

    const { x, y } = node.ax_
    const tx = round(x.t_, 1e4)
    const ty = round(y.t_, 1e4)
    const sx = round(x.s_, 1e6)
    const sy = round(y.s_, 1e6)
    const scaled = sx !== 1 || sy !== 1
    let transform =
        tx || ty || scaled
            ? "translate(" +
              tx +
              "px, " +
              ty +
              "px)" +
              (scaled ? " scale(" + sx + ", " + sy + ")" : "")
            : ""
    const own = ownTransform(node)
    if (own) transform = transform ? transform + " " + own : own
    style.transform = transform || "none"

    if (node.layer_) {
        if (style.willChange !== "transform") style.willChange = "transform"
        node.willChange_ = true
    } else if (node.willChange_) {
        node.willChange_ = false
        style.willChange = ""
    }

    const latest = node.ve_.latestValues as any
    const { fade_: fade, hidden_: hidden } = node
    if (hidden === 1 || fade) {
        const lead = fade === 2 ? node.lead_ : node
        const p = progressOf(lead?.fadeTrack_)
        const base = latest.opacity ?? 1
        const opacity = String(
            round(
                hidden === 1 ? 0 : base * (fade === 1 ? fadeIn(p) : fadeOut(p)),
                1e4
            )
        )
        style.opacity !== opacity && (style.opacity = opacity)
        node.opacity_ = true
    } else restoreOpacity(node, style)

    const visibility = hidden === 2 ? "hidden" : node.visibility_
    style.visibility !== visibility && (style.visibility = visibility)

    const { target_: target, layout_: layout } = node
    const width = length(target.x)
    const height = length(target.y)
    for (const key of correctedKeys) {
        const value = latest[key]
        if (value === undefined) continue
        const corrected =
            key === "boxShadow"
                ? correctShadow(
                      value,
                      width / (length(layout.x) || 1),
                      height / (length(layout.y) || 1)
                  )
                : correctRadius(key, value, width, height)
        corrected !== undefined && ((style as any)[key] = corrected)
    }
}
