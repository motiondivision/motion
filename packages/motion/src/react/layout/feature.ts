import { Component, createElement, useContext } from "react"
import { correctedKeys } from "../../layout/correct"
import { writeProjection } from "../../layout/frame"
import { leaveStack, ProjectionNode, setLead, stacks } from "../../layout/node"
import { layoutNodes } from "../../layout/registry"
import type { VisualElement } from "../../render/VisualElement"
import { isMotionValue } from "../../value"
import { LayoutGroupContext } from "../context/LayoutGroupContext"
import { PresenceContext } from "../context/PresenceContext"
import type { PresenceLayout } from "../types"
import { anyProp, MotionFeatureDefinition } from "../features/definitions"
import {
    isVariantLabel,
    isVariantNode,
    makeLatestValues,
} from "../render/visual-state"
import {
    addNode,
    current,
    disposeLayoutNode,
    flushSnapshots,
    keepSnapshot,
    leaveId,
    leaveNode,
    MotionLayoutNode,
    scheduleCommit,
    willUpdate,
} from "./commit"

type Node = MotionLayoutNode

interface LayoutElement extends VisualElement {
    group_?: any
    takeover_?: boolean
}

const defaultAnchor = { x: 0, y: 0 }

/**
 * The styles a projection writes over, and puts back from the visual
 * element's values when it stops.
 */
const corners = /* @__PURE__ */ correctedKeys.slice(1, 5)
// borderRadius last: it sets every corner
const projected = /* @__PURE__ */ [
    "opacity",
    "visibility",
    "pointerEvents",
].concat(/* @__PURE__ */ correctedKeys.slice(1), "borderRadius")

const isEnabled = /* @__PURE__ */ anyProp(
    "layout layoutId layoutScroll layoutRoot"
)

/**
 * Gives the node the options in `props`. A node that leaves its
 * `layoutId` stops following (or hiding behind) the others, which settle
 * in the next commit.
 */
const setOptions = (node: Node, props: any) => {
    const { layout, layoutId, layoutAnchor } = props
    node.type_ = typeof layout === "string" ? layout : undefined
    node.anchor_ = layoutAnchor ?? defaultAnchor
    node.crossfade_ = props.layoutCrossfade
    node.scroll_ = props.layoutScroll
    /**
     * A fixed scroll container is measured, with its subtree, without the
     * page scroll, as a `layoutRoot` is.
     */
    node.layoutRoot_ = !!props.layoutRoot
    node.root_ =
        node.layoutRoot_ ||
        (node.scroll_ && getComputedStyle(node.element_).position === "fixed")
    node.transition_ = props.transition
    node.still_ = node.layoutRoot_ || (!layout && !layoutId)
    node.dep_ = props.layoutDependency
    if (layoutId !== node.layoutId_) {
        const stack = node.layoutId_ && stacks.get(node.layoutId_)
        if (stack) {
            stack.forEach(willUpdate)
            leaveId(node)
        }
        leaveStack(node)
        setLead(node)
        node.follows_.forEach((follow) => setLead(follow))
        node.hidden_ = node.fade_ = 0
        node.layoutId_ = layoutId
        node.switched_ = !!(layoutId && node.measuredAt_)
    }
}

/**
 * The animate state of an element taking over a `layoutId` (and of the
 * variant children that inherit its labels): it starts there, without its
 * mount animation, as the element it replaces was already shown.
 */
const skipInitial = (ve: VisualElement, animate?: any) => {
    const props = ve.getProps()
    if (isVariantLabel(props.animate)) animate = props.animate
    ve.blockInitialAnimation_ = true
    const values = makeLatestValues(
        { ...props, initial: false },
        { animate },
        null
    )
    for (const key in values) {
        const value = ve.getValue(key)
        value ? value.jump(values[key]) : ve.setStaticValue(key, values[key])
    }
    ve.children.forEach((child) => {
        const childProps = child.getProps()
        isVariantNode(childProps) &&
            childProps.initial === undefined &&
            skipInitial(child, animate)
    })
    ve.render()
}

/**
 * The layout feature of one motion component: a projection node for its
 * element, kept in step with its props. It joins its `LayoutGroup`, and
 * with a `layoutId` inside `AnimatePresence` holds the exit back while it
 * animates into the element that takes the lead back.
 */
const LayoutFeature = (ve: LayoutElement) => {
    let node: Node | undefined
    let unregister: VoidFunction | undefined
    let isPresent = true
    const presenceId = {}
    let presenceLayout: PresenceLayout | undefined

    const stop = () => {
        if (node) {
            node.offs_?.forEach((off) => off())
            node.layoutId_ && leaveId(node)
            ve.group_?.remove(node)
            ve.group_?.dirty(current())
            presenceLayout?.nodes_.delete(node)
            presenceLayout = undefined
            disposeLayoutNode(node, true)
            node = undefined
        }
        unregister?.()
        unregister = undefined
    }

    const update = () => {
        const props = ve.getProps()
        const element = ve.current as HTMLElement | null
        /**
         * An element with `display: contents` has no box: its children
         * animate as children of its parent.
         */
        if (
            !isEnabled(props) ||
            !element ||
            props.style?.display === "contents"
        )
            return stop()
        if (!node || node.gone_ || node.element_ !== element) {
            node && stop()
            const created: Node = (node = new ProjectionNode(
                element,
                ve,
                ve.on("Render", () => writeProjection(created))
            ))
            ve.projection = created
            layoutNodes.set(element, created)
            created.willUpdate = () => willUpdate(created)
            created.offs_ = [
                ve.on("LayoutAnimationStart", () =>
                    ve.getProps().onLayoutAnimationStart?.()
                ),
                ve.on("LayoutAnimationComplete", () =>
                    ve.getProps().onLayoutAnimationComplete?.()
                ),
            ]
            setOptions(created, props)
            ve.group_?.add(created)
            addNode(created)
            if (ve.takeover_) {
                ve.takeover_ = false
                skipInitial(ve)
            }
        }
        setOptions(node, props)
        /**
         * Static styles it writes over are values of the visual element,
         * so it corrects them and puts them back.
         */
        const { style } = props
        for (const key of projected) {
            const value = style?.[key]
            if (
                value !== undefined &&
                !isMotionValue(value) &&
                !ve.values.has(key)
            ) {
                for (const name of key === "borderRadius" ? corners : [key]) {
                    ve.latestValues[name] = value
                }
            }
        }

        const presence = ve.presenceContext
        const layout = presence?.layout_
        if (layout !== presenceLayout) {
            presenceLayout?.nodes_.delete(node)
            presenceLayout = layout
            if (layout) {
                layout.nodes_.add(node)
                layout.flush_ = flushSnapshots
            }
        }
        if (props.layoutId && presence?.register && !unregister) {
            unregister = presence.register(presenceId)
        }
        const present = presence?.isPresent !== false
        if (present !== isPresent) {
            isPresent = present
            const current = node
            current.exiting_ = !present
            let done = false
            current.release_ = present
                ? undefined
                : () => {
                      if (!done && current.exiting_) {
                          done = true
                          presence.onExitComplete?.(presenceId)
                      }
                  }
            /**
             * Back before its exit finished: it takes the lead again.
             */
            present && leaveStack(current)
            willUpdate(current)
            flushSnapshots()
            scheduleCommit()
        }
    }

    return { mount: update, update, unmount: stop }
}

interface MeasureProps {
    visualElement: LayoutElement
    props: any
    isPresent: boolean
    group: any
}

/**
 * Rendered inside each motion component with the layout feature, for
 * React's commit phases: it queues a snapshot of the node when the
 * component renders (unless `layoutDependency` is unchanged), together
 * with the rest of its `LayoutGroup`, takes the queued snapshots before
 * React changes the DOM and has them measured after. An element mounting
 * with the `layoutId` of a shown element snapshots that element as it
 * renders (it may be removed in the same commit).
 */
class Measure extends Component<MeasureProps> {
    dep_?: any
    present_?: boolean

    render() {
        const { visualElement: ve, props, isPresent, group } = this.props
        ve.group_ = group
        const node = ve.projection as Node | undefined
        const dep = props.layoutDependency
        const first = this.present_ === undefined
        if (first) {
            const stack = props.layoutId && stacks.get(props.layoutId)
            const lead = stack && (stack[stack.length - 1] as Node)
            if (lead && lead !== node && lead.element_.isConnected) {
                stack.forEach(willUpdate)
                flushSnapshots(true)
                ve.takeover_ = true
            }
        }
        /**
         * A node measured before this first render has a feature that
         * arrived after its component mounted: this render may change it.
         */
        if (
            node &&
            !node.gone_ &&
            (first
                ? node.measuredAt_
                : dep === undefined ||
                  dep !== this.dep_ ||
                  isPresent !== this.present_)
        ) {
            setOptions(node, props)
            willUpdate(node)
            group?.dirty(current())
            /**
             * A mount has no getSnapshotBeforeUpdate: the DOM is unchanged
             * until this render commits.
             */
            first && flushSnapshots(true)
        }
        this.dep_ = dep
        this.present_ = isPresent
        return null
    }

    getSnapshotBeforeUpdate() {
        flushSnapshots(true)
        return null
    }

    componentDidUpdate() {
        scheduleCommit()
    }

    componentDidMount() {
        const node = this.props.visualElement.projection
        if (node) {
            this.props.group?.add(node)
            scheduleCommit()
        }
    }

    /**
     * As a node leaves (before React removes its element), the rest of its
     * `LayoutGroup` is snapshotted. One with a `layoutId` keeps where it
     * was shown, for the element that takes its place (the others of its
     * stack are snapshotted too).
     */
    componentWillUnmount() {
        const node = this.props.visualElement.projection as Node | undefined
        if (!node || node.gone_) return
        if (node.layoutId_) {
            keepSnapshot(node)
            stacks.get(node.layoutId_)?.forEach(willUpdate)
        }
        /**
         * An exiting child leaves: the rest of its `AnimatePresence` may
         * move.
         */
        const flush = current()
        const presence = this.props.visualElement.presenceContext?.layout_
        if (node.exiting_ && presence && presence.at_ !== flush) {
            presence.at_ = flush
            presence.nodes_.forEach((other: Node) => other.willUpdate?.())
        }
        const { group } = this.props
        group?.remove(node)
        group?.dirty(flush)
        flushSnapshots()
        leaveNode(node)
    }
}

const MeasureLayout = (props: { visualElement: LayoutElement; props: any }) =>
    createElement(Measure, {
        ...props,
        isPresent: useContext(PresenceContext)?.isPresent !== false,
        group: useContext(LayoutGroupContext).group,
    })

/**
 * Layout animations (`layout`, `layoutId`, `LayoutGroup`...).
 */
export const layout: MotionFeatureDefinition = {
    isEnabled,
    Feature: LayoutFeature as MotionFeatureDefinition["Feature"],
    Component: MeasureLayout as MotionFeatureDefinition["Component"],
}
