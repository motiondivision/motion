import {
    Axis,
    AxisDelta,
    Box,
    Delta,
    Point,
    SubscriptionManager,
} from "motion-utils"
import {
    MultiValueRef,
    startValueAnimation,
} from "../../animation/animate/multi-value"
import { spring } from "../../animation/generators/spring"
import { calcGeneratorDuration } from "../../animation/generators/utils/calc-duration"
import { notifyLayoutAnimationStart } from "../../animation/utils/notify-inspector"
import { getOptimisedAppearId } from "../../animation/optimized-appear/get-appear-id"
import {
    AnimationPlaybackControlsWithThen,
    MotionPath,
    PathInterpolator,
    Transition,
    ValueAnimationOptions,
} from "../../animation/types"
import { getValueTransition } from "../../animation/utils/get-value-transition"
import { cancelFrame, frame, frameData } from "../../frameloop"
import { flushFrame } from "../../frameloop/flush-frame"
import { microtask } from "../../frameloop/microtask"
import type { Process } from "../../frameloop/types"
import { elementDragControls } from "../../gestures/drag/state/controls"
import type { MotionNodeOptions } from "../../node/types"
import type { ResolvedValues } from "../../render/types"
import { scaleCorrectors } from "../../render/utils/is-forced-motion-value"
import { transformProps } from "../../render/utils/keys-transform"
import type { MotionStyle, VisualElement } from "../../render/VisualElement"
import { statsBuffer } from "../../stats/buffer"
import { delay } from "../../utils/delay"
import { isRefObject } from "../../utils/is-ref-object"
import { isSVGElement } from "../../utils/is-svg-element"
import { isSVGSVGElement } from "../../utils/is-svg-svg-element"
import { mixNumber } from "../../utils/mix/number"
import { MotionValue, motionValue } from "../../value"
import { resolveMotionValue } from "../../value/utils/resolve-motion-value"
import { mixValues } from "../animation/mix-values"
import {
    pointToProgressVelocity,
    resolveAutoMass,
} from "../animation/layout-velocity"
import {
    compositorLayers,
    isRepainting,
    transformGroups,
} from "../../animation/waapi/transforms/groups"
import { copyAxisInto, copyBoxInto } from "../geometry/copy"
import {
    applyBoxDelta,
    applyTreeDeltas,
    transformBox,
    translateAxis,
} from "../geometry/delta-apply"
import {
    calcBoxDelta,
    calcLength,
    calcRelativeBox,
    calcRelativePosition,
    isNear,
} from "../geometry/delta-calc"
import { removeBoxTransforms } from "../geometry/delta-remove"
import { roundBox } from "../geometry/round"
import { createBox, createDelta } from "../geometry/models"
import {
    aspectRatio,
    axisDeltaEquals,
    boxEquals,
    boxEqualsRounded,
    isDeltaZero,
} from "../geometry/utils"
import { NodeStack } from "../shared/stack"
import { defaultScaleCorrectors } from "../styles/default-scale-correctors"
import { buildProjectionTransform } from "../styles/transform"
import { eachAxis } from "../utils/each-axis"
import { FlatTree } from "../utils/flat-tree"
import {
    angleTransforms,
    has2DTranslate,
    hasDistortingTransform,
    hasScale,
    hasTransform,
} from "../utils/has-transform"
import { globalProjectionState } from "./state"
import {
    InitialPromotionConfig,
    IProjectionNode,
    LayoutEvents,
    LayoutUpdateData,
    Measurements,
    Phase,
    ProjectionNodeConfig,
    ProjectionNodeOptions,
    ScrollMeasurements,
} from "./types"

/**
 * We use 1000 as the animation target as 0-1000 maps better to pixels than 0-1
 * which has a noticeable difference in spring animations
 */
const animationTarget = 1000

/**
 * The most compositor layers Motion makes at once. A node that starts to
 * move in a layout animation gets a layer through will-change: transform
 * while the layers there already are, the elements with a WAAPI animation
 * (see compositorLayers) and the nodes that start with it fit this budget.
 * A layer is painted once and then only moved, where a node without one
 * repaints every frame. Each layer also costs the main thread and the GPU a
 * little, so past this the nodes that start move without one.
 *
 * A node keeps what it starts with until it stops, as adding or removing
 * layers mid-animation costs a frame. A node whose animation stays far
 * outside the viewport never gets a layer, and doesn't use the budget.
 *
 * It's will-change rather than translate3d as Chrome paints a translate3d
 * layer again whenever its sub-pixel offset changes, and every node rather
 * than only parents as a layer repaints when a child moves inside it.
 *
 * A computer gets a budget of 300: with a few hundred layers in view, Chrome
 * spends more main-thread time making and committing them than the repaints
 * would cost. Touch devices get 100, as a phone's GPU loses frames with a few
 * hundred layers where a computer's doesn't.
 */
const layerBudget = () =>
    window.matchMedia?.("(pointer: coarse)").matches ? 100 : 300

let layers = 0
const starting: IProjectionNode[] = []

/**
 * A scale-corrected value, like borderRadius or boxShadow, changes on every
 * frame that the node's scale does. The node repaints on each of those
 * frames, so a layer would only add its cost.
 */
const isCorrecting = (node: IProjectionNode) => {
    const { projectionDelta, treeScale } = node
    if (
        projectionDelta!.x.scale * treeScale!.x !== 1 ||
        projectionDelta!.y.scale * treeScale!.y !== 1
    ) {
        const values = node.animationValues || node.latestValues
        for (const key in scaleCorrectors) {
            if (values[key] !== undefined) return true
        }
    }
}

/**
 * Whether a node repaints on every frame, for a corrected value or for
 * another style that animates on it (see repaintLimit).
 */
const repaints = (node: IProjectionNode) =>
    isCorrecting(node) || isRepainting(node.instance as object)

/**
 * A layoutRoot always projects, so a node moves while it has a target. One
 * that keeps its place in its parent has no transform to write, so it
 * doesn't start until it has one. A node with no delta draws no transform
 * either: a shared element that closed mid-animation can keep its target
 * after a measure clears its delta, with nothing dirty to rebuild it.
 */
const countLayer = (node: IProjectionNode) => {
    const { projectionDelta, treeScale } = node
    if (
        !(
            (node.relativeTarget || node.targetDelta) &&
            node.layout &&
            projectionDelta
        )
    ) {
        node.hasLayer = undefined
    } else if (node.hasLayer) {
        repaints(node) ? (node.hasLayer = false) : layers++
    } else if (
        node.hasLayer === undefined &&
        (!isDeltaZero(projectionDelta) ||
            treeScale!.x !== 1 ||
            treeScale!.y !== 1)
    ) {
        repaints(node) ? (node.hasLayer = false) : starting.push(node)
    }
}

/**
 * Whether a node's boxes aren't where the page draws it: in a scrolling
 * or fixed element, or moved by a transform.
 */
const hasOwnSpace = (node: IProjectionNode) =>
    !!(
        node.scroll?.wasRoot ||
        node.options.layoutScroll ||
        hasTransform(node.latestValues)
    )

/**
 * Whether the boxes a node moves between, its target as it starts and its
 * layout, come within a viewport of the viewport. A node with boxes the
 * page doesn't draw as they are counts as in view.
 */
const isAxisInView = (from: Axis, to: Axis, scroll: number, size: number) =>
    Math.max(from.max, to.max) > scroll - size &&
    Math.min(from.min, to.min) < scroll + size * 2

const isInView = (
    node: IProjectionNode,
    x: number,
    y: number,
    width: number,
    height: number
) =>
    !node.target ||
    hasOwnSpace(node) ||
    node.path.some((ancestor, i) => !!i && hasOwnSpace(ancestor)) ||
    (isAxisInView(node.target.x, node.layout!.layoutBox.x, x, width) &&
        isAxisInView(node.target.y, node.layout!.layoutBox.y, y, height))

let id = 0

/**
 * Move accelerated transforms back to the main thread. The WAAPI animation
 * hid startUpdate()'s reset of rotations, skews and z, and moving off it
 * writes the whole transform back, so reset them again before this node
 * is measured.
 */
const demoteTransforms = (node: IProjectionNode) =>
    node.instance &&
    transformGroups.get(node.instance)?.demote_() &&
    node.resetSkewAndRotation()

/**
 * The two ends of a shared layout animation are placed in page space
 * with their ancestors' transforms, from latestValues, which an
 * accelerated transform doesn't update. So while any shared animation
 * runs, their ancestors' transforms run on the main thread. Once none
 * does, they're rebuilt, and move back to the compositor.
 */
const heldAncestors = new Set<object>()
let isSharing: unknown

const holdAncestors = (node: IProjectionNode) =>
    node.path.forEach(({ instance }) => {
        const group = transformGroups.get(instance as object)
        /**
         * One on a scroll timeline couldn't come back to the compositor.
         */
        group &&
            !group.isScrolling_ &&
            group.demote_(true) &&
            heldAncestors.add(instance as object)
    })

const holdSharedAncestors = (node: IProjectionNode) =>
    node.resumingFrom &&
    ((isSharing = 1), holdAncestors(node), holdAncestors(node.resumingFrom))

const releaseAncestor = (instance: object) => {
    transformGroups.get(instance)?.schedule_(true)
    heldAncestors.delete(instance)
}

function cancelTreeOptimisedTransformAnimations(
    projectionNode: IProjectionNode
) {
    projectionNode.hasCheckedOptimisedAppear = true
    if (projectionNode.root === projectionNode) return

    const { visualElement } = projectionNode.options

    if (!visualElement) return

    const appearId = getOptimisedAppearId(visualElement)

    if (window.MotionHasOptimisedAnimation!(appearId, "transform")) {
        const { layout, layoutId } = projectionNode.options
        window.MotionCancelOptimisedAnimation!(
            appearId,
            "transform",
            frame,
            !(layout || layoutId)
        )
    }

    const { parent } = projectionNode
    if (parent && !parent.hasCheckedOptimisedAppear) {
        cancelTreeOptimisedTransformAnimations(parent)
    }
}

function getClosestProjectingNode(
    visualElement?: VisualElement<
        unknown,
        unknown,
        { allowProjection?: boolean }
    >
): IProjectionNode | undefined {
    if (!visualElement) return undefined

    return visualElement.options.allowProjection !== false
        ? visualElement.projection
        : getClosestProjectingNode(visualElement.parent)
}

export function createProjectionNode<I>({
    attachResizeListener,
    defaultParent,
    measureScroll,
    checkIsScrollRoot,
    resetTransform,
}: ProjectionNodeConfig<I>) {
    /**
     * Correctors registered via addScaleCorrector before projection loaded
     * (e.g. with an async LazyMotion bundle) take precedence over the defaults.
     * Applied here rather than at module scope so bundlers can drop projection
     * when it's unused.
     */
    Object.assign(scaleCorrectors, {
        ...defaultScaleCorrectors,
        ...scaleCorrectors,
    })

    return class ProjectionNode implements IProjectionNode<I> {
        /**
         * Create the projection node of a `motion` component's VisualElement,
         * from its props. This runs while the component renders, before its
         * children. It's here rather than in the component so React
         * bundles only include it with the features that supply a
         * ProjectionNode. Vanilla bundles that use the projection node
         * (animateLayout()) include it too, as a class static can't be
         * tree-shaken.
         */
        static create(
            visualElement: VisualElement<any>,
            props: MotionNodeOptions,
            initialPromotionConfig?: InitialPromotionConfig
        ) {
            if (visualElement.projection) return

            const {
                layoutId,
                layout,
                drag,
                dragConstraints,
                layoutScroll,
                layoutRoot,
                layoutAnchor,
                layoutCrossfade,
            } = props

            const projection = (visualElement.projection = new this(
                visualElement.latestValues,
                props["data-framer-portal-id"]
                    ? undefined
                    : getClosestProjectingNode(visualElement.parent)
            ) as IProjectionNode)

            projection.setOptions({
                layoutId,
                layout,
                alwaysMeasureLayout:
                    !!drag || (dragConstraints && isRefObject(dragConstraints)),
                visualElement,
                /**
                 * TODO: Update options in an effect. This could be tricky as it'll be too late
                 * to update by the time layout animations run.
                 * We also need to fix this safeToRemove by linking it up to the one returned by usePresence,
                 * ensuring it gets called if there's no potential layout animations.
                 *
                 */
                animationType: typeof layout === "string" ? layout : "both",
                initialPromotionConfig,
                crossfade: layoutCrossfade,
                layoutScroll,
                layoutRoot,
                layoutAnchor,
            })

            if (visualElement.current && !projection.instance) {
                projection.mount(visualElement.current)
            }

            /**
             * This node will take over from its layoutId's current lead, so snapshot
             * the lead now, while rendering. By the time the lead unmounts (or this
             * node mounts) React may already have committed DOM changes that come
             * before it in the tree, like a sibling changing height, and a snapshot
             * taken then starts the animation from a position never seen on screen.
             *
             * If React discards this render (e.g. it suspends), nothing else
             * completes the update, so check it after the next frame as an
             * unmounting node does.
             */
            const lead = projection.getStack()?.lead
            if (lead && !projection.root!.isUpdateBlocked()) {
                lead.willUpdate()
                lead.scheduleCheckAfterUnmount()
            }
        }

        /**
         * A unique ID generated for every projection node.
         */
        id: number = id++

        /**
         * An id that represents a unique session instigated by startUpdate.
         */
        animationId: number = 0

        animationCommitId = 0

        /**
         * A reference to the platform-native node (currently this will be a HTMLElement).
         */
        instance: I | undefined

        /**
         * A reference to the root projection node. There'll only ever be one tree and one root.
         */
        root: IProjectionNode

        /**
         * A reference to this node's parent.
         */
        parent?: IProjectionNode

        /**
         * A path from this node to the root node. This provides a fast way to iterate
         * back up the tree.
         */
        path: IProjectionNode[]

        /**
         * A Set containing all this component's children. This is used to iterate
         * through the children.
         *
         * TODO: This could be faster to iterate as a flat array stored on the root node.
         */
        children = new Set<IProjectionNode>()

        /**
         * Options for the node. We use this to configure what kind of layout animations
         * we should perform (if any).
         */
        options: ProjectionNodeOptions = {}

        /**
         * A snapshot of the element's state just before the current update. This is
         * hydrated when this node's `willUpdate` method is called and scrubbed at the
         * end of the tree's `didUpdate` method.
         */
        snapshot: Measurements | undefined

        /**
         * A box defining the element's layout relative to the page. This will have been
         * captured with all parent scrolls and projection transforms unset.
         */
        layout: Measurements | undefined

        /**
         * A measurement taken just before the current update of a dragged node
         * without a snapshot (one without `layout`).
         */
        dragSnapshot: Measurements | undefined

        /**
         * The nearest dragged ancestor, recorded in willUpdate.
         */
        dragAncestor: IProjectionNode | undefined

        /**
         * The layout used to calculate the previous layout animation. We use this to compare
         * layouts between renders and decide whether we need to trigger a new layout animation
         * or just let the current one play out.
         */
        targetLayout?: Box

        /**
         * A mutable data structure we use to apply all parent transforms currently
         * acting on the element's layout. It's from here we can calculate the projectionDelta
         * required to get the element from its layout into its calculated target box.
         */
        layoutCorrected: Box

        /**
         * An ideal projection transform we want to apply to the element. This is calculated,
         * usually when an element's layout has changed, and we want the element to look as though
         * its in its previous layout on the next frame. From there, we animated it down to 0
         * to animate the element to its new layout.
         */
        targetDelta?: Delta

        /**
         * A mutable structure representing the visual bounding box on the page where we want
         * and element to appear. This can be set directly but is currently derived once a frame
         * from apply targetDelta to layout.
         */
        target?: Box

        /**
         * A mutable structure describing a visual bounding box relative to the element's
         * projected parent. If defined, target will be derived from this rather than targetDelta.
         * If not defined, we'll attempt to calculate on the first layout animation frame
         * based on the targets calculated from targetDelta. This will transfer a layout animation
         * from viewport-relative to parent-relative.
         */
        relativeTarget?: Box

        relativeTargetOrigin?: Box
        relativeParent?: IProjectionNode

        /**
         * We use this to detect when its safe to shut down part of a projection tree.
         * We have to keep projecting children for scale correction and relative projection
         * until all their parents stop performing layout animations.
         */
        isTreeAnimating = false

        isAnimationBlocked = false

        /**
         * If true, attempt to resolve relativeTarget.
         */
        attemptToResolveRelativeTarget?: boolean

        /**
         * A mutable structure that represents the target as transformed by the element's
         * latest user-set transforms (ie scale, x)
         */
        targetWithTransforms?: Box

        /**
         * The previous projection delta, which we can compare with the newly calculated
         * projection delta to see if we need to render.
         */
        prevProjectionDelta?: Delta

        /**
         * A calculated transform that will project an element from its layoutCorrected
         * into the target. This will be used by children to calculate their own layoutCorrect boxes.
         */
        projectionDelta?: Delta

        /**
         * A calculated transform that will project an element from its layoutCorrected
         * into the targetWithTransforms.
         */
        projectionDeltaWithTransform?: Delta

        /**
         * If we're tracking the scroll of this element, we store it here.
         */
        scroll?: ScrollMeasurements

        /**
         * Flag to true if we think this layout has been changed. We can't always know this,
         * currently we set it to true every time a component renders, or if it has a layoutDependency
         * if that has changed between renders. Additionally, components can be grouped by LayoutGroup
         * and if one node is dirtied, they all are.
         */
        isLayoutDirty = false

        /**
         * Flag to true if we think the projection calculations for this node needs
         * recalculating as a result of an updated transform or layout animation.
         */
        isProjectionDirty = false

        /**
         * Flag to true if the layout *or* transform has changed. This then gets propagated
         * throughout the projection tree, forcing any element below to recalculate on the next frame.
         */
        isSharedProjectionDirty = false

        /**
         * Flag transform dirty. This gets propagated throughout the whole tree but is only
         * respected by shared nodes.
         */
        isTransformDirty = false

        /**
         * Block layout updates for instant layout transitions throughout the tree.
         */
        updateManuallyBlocked = false

        updateBlockedByResize = false

        /**
         * Set to true between the start of the first `willUpdate` call and the end of the `didUpdate`
         * call.
         */
        isUpdating = false

        /**
         * The page boxes of transformed ancestors, kept while the root
         * measures its nodes before and after an update. Only the root
         * sets it, so it's declared rather than made on every node.
         */
        declare pageBoxes?: Map<IProjectionNode, Box>

        /**
         * If this is an SVG element we currently disable projection transforms
         */
        isSVG = false

        /**
         * Flag to true (during promotion) if a node doing an instant layout transition needs to reset
         * its projection styles.
         */
        needsReset = false

        /**
         * Set when this node gives up its layoutId, so styles it was given
         * while following another node are cleared on its next render.
         */
        needsShow?: boolean

        /**
         * Flags whether this node should have its transform reset prior to measuring.
         */
        shouldResetTransform = false

        /**
         * Store whether this node has been checked for optimised appear animations. As
         * effects fire bottom-up, and we want to look up the tree for appear animations,
         * this makes sure we only check each path once, stopping at nodes that
         * have already been checked.
         */
        hasCheckedOptimisedAppear = false

        /**
         * An object representing the calculated contextual/accumulated/tree scale.
         * This will be used to scale calculated projection transforms, as these are
         * calculated in screen-space but need to be scaled for elements to visually
         * make it to their calculated destinations.
         *
         * TODO: Lazy-init
         */
        treeScale: Point = { x: 1, y: 1 }

        /**
         * Is hydrated with a projection node if an element is animating from another.
         */
        resumeFrom?: IProjectionNode

        /**
         * Is hydrated with a projection node if an element is animating from another.
         */
        resumingFrom?: IProjectionNode

        /**
         * A reference to the element's latest animated values. This is a reference shared
         * between the element's VisualElement and the ProjectionNode.
         */
        latestValues: ResolvedValues

        /**
         *
         */
        declare eventHandlers?: Map<LayoutEvents, SubscriptionManager<any>>

        nodes?: FlatTree

        depth: number

        /**
         * If transformTemplate generates a different value before/after the
         * update, we need to reset the transform.
         */
        prevTransformTemplateValue: string | undefined

        preserveOpacity?: boolean

        hasTreeAnimated = false

        /**
         * Whether the layout animation "didUpdate" handler has been registered.
         */
        hasLayoutListener?: boolean

        /**
         * Whether this node is one its root walks, or will be once it's
         * mounted. See joinTree().
         */
        inTree?: boolean

        constructor(
            latestValues: ResolvedValues = {},
            parent: IProjectionNode | undefined = defaultParent?.()
        ) {
            this.latestValues = latestValues
            this.root = parent ? parent.root || parent : this
            this.path = parent ? [...parent.path, parent] : []
            this.parent = parent

            this.depth = parent ? parent.depth + 1 : 0

            for (let i = 0; i < this.path.length; i++) {
                this.path[i].shouldResetTransform = true
            }

            /**
             * There's a node for every motion component, so what only the
             * root uses is only made for it.
             */
            if (this.root === this) {
                this.nodes = new FlatTree()
                this.sharedNodes = new Map()
                this.updateProjection = this.updateProjection.bind(this)
            }
        }

        addEventListener(name: LayoutEvents, handler: any) {
            const handlers = (this.eventHandlers ||= new Map())
            if (!handlers.has(name)) {
                handlers.set(name, new SubscriptionManager())
            }

            return handlers.get(name)!.add(handler)
        }

        notifyListeners(name: LayoutEvents, ...args: any) {
            this.eventHandlers?.get(name)?.notify(...args)
        }

        hasListeners(name: LayoutEvents) {
            return !!this.eventHandlers?.has(name)
        }

        /**
         * Lifecycles
         */
        mount(instance: I) {
            if (this.instance) return

            this.isSVG = isSVGElement(instance) && !isSVGSVGElement(instance)

            this.instance = instance
            this.written = {}

            const { layoutId, layout, visualElement } = this.options
            if (visualElement && !visualElement.current) {
                visualElement.mount(instance)
            }

            this.inTree ? this.root.nodes!.add(this) : joinTree(this)
            this.parent?.children.add(this)

            if (this.root.hasTreeAnimated && (layout || layoutId)) {
                this.isLayoutDirty = true
            }

            if (attachResizeListener) {
                let cancelDelay: VoidFunction
                let innerWidth = 0

                const resizeUnblockUpdate = () =>
                    (this.root.updateBlockedByResize = false)

                // Set initial innerWidth in a frame.read callback to batch the read
                frame.read(() => {
                    innerWidth = window.innerWidth
                })

                attachResizeListener(instance, () => {
                    const newInnerWidth = window.innerWidth
                    if (newInnerWidth === innerWidth) return

                    innerWidth = newInnerWidth

                    this.root.updateBlockedByResize = true

                    cancelDelay?.()
                    cancelDelay = delay(resizeUnblockUpdate, 250)

                    if (globalProjectionState.hasAnimatedSinceResize) {
                        globalProjectionState.hasAnimatedSinceResize = false
                        this.nodes!.forEach(finishAnimation)
                    }
                })
            }

            if (layoutId) {
                this.root.registerSharedNode(layoutId, this)
            }

            this.addLayoutListener()

            /**
             * A draggable element can be given its node after its drag
             * controls, for instance when the layout feature loads later
             * or animateLayout() first runs, and even during a drag.
             */
            elementDragControls.get(visualElement!)?.followProjection()
        }

        /**
         * Only register the layout animation handler if this node requires
         * layout animation. This is called on mount, and again whenever options
         * change, as `layout` or `layoutId` may be enabled after mount.
         */
        addLayoutListener() {
            const { layoutId, layout, visualElement, animate } = this.options

            if (
                !this.instance ||
                this.hasLayoutListener ||
                animate === false ||
                !visualElement ||
                !(layoutId || layout)
            )
                return

            this.hasLayoutListener = true
            this.addEventListener(
                "didUpdate",
                ({
                    delta,
                    hasLayoutChanged,
                    hasRelativeLayoutChanged,
                    layout: newLayout,
                }: LayoutUpdateData) => {
                    if (this.isAnimationBlocked) {
                        this.target = undefined
                        this.relativeTarget = undefined
                        return
                    }

                    // TODO: Check here if an animation exists
                    const layoutTransition =
                        this.options.transition ||
                        visualElement.getDefaultTransition() ||
                        defaultLayoutTransition

                    const {
                        onLayoutAnimationStart,
                        onLayoutAnimationComplete,
                    } = visualElement.getProps()

                    /**
                     * The target layout of the element might stay the same,
                     * but its position relative to its parent has changed.
                     */
                    const hasTargetChanged =
                        !this.targetLayout ||
                        !boxEqualsRounded(this.targetLayout, newLayout)
                    /*
                     * Note: Disabled to fix relative animations always triggering new
                     * layout animations. If this causes further issues, we can try
                     * a different approach to detecting relative target changes.
                     */
                    // || hasRelativeLayoutChanged

                    /**
                     * If the layout hasn't seemed to have changed, it might be that the
                     * element is visually in the same place in the document but its position
                     * relative to its parent has indeed changed. So here we check for that.
                     */
                    const hasOnlyRelativeTargetChanged =
                        !hasLayoutChanged && hasRelativeLayoutChanged

                    if (
                        this.options.layoutRoot ||
                        this.resumeFrom ||
                        hasOnlyRelativeTargetChanged ||
                        (hasLayoutChanged &&
                            (hasTargetChanged || !this.currentAnimation))
                    ) {
                        if (this.resumeFrom) {
                            this.resumingFrom = this.resumeFrom
                            this.resumingFrom.resumingFrom = undefined
                        }

                        const animationOptions = {
                            ...getValueTransition(layoutTransition, "layout"),
                            onPlay: onLayoutAnimationStart,
                            onComplete: onLayoutAnimationComplete,
                        }

                        if (
                            visualElement.shouldReduceMotion ||
                            this.options.layoutRoot
                        ) {
                            animationOptions.delay = 0
                            animationOptions.type = false
                        }

                        this.startAnimation(animationOptions)
                        /**
                         * Set animation origin after starting animation to avoid layout jump
                         * caused by stopping previous layout animation
                         */
                        this.setAnimationOrigin(
                            delta,
                            hasOnlyRelativeTargetChanged,
                            (animationOptions as { path?: MotionPath }).path
                        )
                    } else {
                        /**
                         * If the layout hasn't changed and we have an animation that hasn't started yet,
                         * finish it immediately. Otherwise it will be animating from a location
                         * that was probably never committed to screen and look like a jumpy box.
                         */

                        if (!hasLayoutChanged) {
                            finishAnimation(this)
                        }

                        this.isLead() && this.options.onExitComplete?.()
                    }

                    this.targetLayout = newLayout
                }
            )
        }

        unmount() {
            this.options.layoutId && this.willUpdate(true, true)
            this.root.nodes!.remove(this)
            this.getStack()?.remove(this)
            this.parent?.children.delete(this)
            this.instance = undefined
            this.eventHandlers?.clear()
            this.hasLayoutListener = false

            this.root === this && cancelFrame(this.updateProjection)
        }

        // only on the root
        blockUpdate() {
            this.updateManuallyBlocked = true
        }

        unblockUpdate() {
            this.updateManuallyBlocked = false
        }

        isUpdateBlocked() {
            return this.updateManuallyBlocked || this.updateBlockedByResize
        }

        // Note: currently only running on root node
        startUpdate(isUnmount?: boolean) {
            if (this.isUpdateBlocked()) return

            this.isUpdating = true
            this.pageBoxes = new Map()

            this.nodes?.forEach(resetSkewAndRotation)
            this.animationId++

            /**
             * Before the DOM changes, and after the reset above. With this
             * update's animationId, so ancestors' scroll is read once.
             *
             * An update that starts in an unmount starts while React is
             * already changing the DOM, too late for this snapshot, so
             * dragged nodes use their last layout.
             */
            isUnmount || this.nodes?.forEach(snapshotDragged)
        }

        getTransformTemplate() {
            const { visualElement } = this.options
            return visualElement?.getProps().transformTemplate
        }

        willUpdate(shouldNotifyListeners = true, isUnmount?: boolean) {
            this.root.hasTreeAnimated = true
            joinTree(this, true)

            if (this.root.isUpdateBlocked()) {
                this.options.onExitComplete?.()
                return
            }

            /**
             * If we're running optimised appear animations then these must be
             * cancelled before measuring the DOM. This is so we can measure
             * the true layout of the element rather than the WAAPI animation
             * which will be unaffected by the resetSkewAndRotate step.
             *
             * Note: This is a DOM write. Worst case scenario is this is sandwiched
             * between other snapshot reads which will cause unnecessary style recalculations.
             * This has to happen here though, as we don't yet know which nodes will need
             * snapshots in startUpdate(), but we only want to cancel optimised animations
             * if a layout animation measurement is actually going to be affected by them.
             */
            if (
                window.MotionCancelOptimisedAnimation &&
                !this.hasCheckedOptimisedAppear
            ) {
                cancelTreeOptimisedTransformAnimations(this)
            }

            !this.root.isUpdating && this.root.startUpdate(isUnmount)

            /**
             * An unmount updates while React is changing the DOM, so the
             * ancestors measured before it may have moved.
             */
            if (isUnmount) this.root.pageBoxes = undefined

            if (this.isLayoutDirty) return

            /**
             * Accelerated transforms aren't reflected in latestValues or
             * removed by resetTransform, so move them back to the main
             * thread before this node, or its ancestors, are measured.
             */
            demoteTransforms(this)

            this.isLayoutDirty = true
            for (let i = 0; i < this.path.length; i++) {
                const node = this.path[i]
                prepareAncestor(node)

                if (node.options.layoutRoot) {
                    node.willUpdate(false)
                }

                /**
                 * Measure the nearest dragged ancestor before the DOM
                 * changes, so this node can follow its layout change.
                 */
                if (node.isAnimationBlocked) {
                    node.dragSnapshot ||= node.measure()
                    this.dragAncestor = node
                }
            }

            const { layoutId, layout } = this.options
            if (layoutId === undefined && !layout) return

            const transformTemplate = this.getTransformTemplate()
            this.prevTransformTemplateValue = transformTemplate
                ? transformTemplate(this.latestValues, "")
                : undefined

            this.updateSnapshot()
            shouldNotifyListeners && this.notifyListeners("willUpdate")
        }

        // Note: Currently only running on root node
        updateScheduled = false

        update() {
            this.updateScheduled = false

            /**
             * The snapshot pass is over, whichever way this update goes.
             */
            this.pageBoxes = undefined

            const updateWasBlocked = this.isUpdateBlocked()

            // When doing an instant transition, we skip the layout update,
            // but should still clean up the measurements so that the next
            // snapshot could be taken correctly.
            if (updateWasBlocked) {
                const wasBlockedByResize = this.updateBlockedByResize

                this.unblockUpdate()
                this.updateBlockedByResize = false
                this.clearAllSnapshots()

                /**
                 * When blocked by resize, still measure layouts so
                 * callbacks like onLayoutMeasure fire (e.g. Reorder).
                 * Skip notifyLayoutUpdate to prevent animations.
                 */
                if (wasBlockedByResize) {
                    this.nodes!.forEach(forceLayoutMeasure)
                }

                this.nodes!.forEach(clearMeasurements)
                return
            }

            /**
             * If this is a repeat of didUpdate then ignore the animation.
             */
            if (this.animationId <= this.animationCommitId) {
                this.nodes!.forEach(clearIsLayoutDirty)
                return
            }

            this.animationCommitId = this.animationId

            if (!this.isUpdating) {
                this.nodes!.forEach(clearIsLayoutDirty)
            } else {
                this.isUpdating = false

                /**
                 * Ensure animation-blocked nodes (e.g. during drag)
                 * get measured even when memoized (willUpdate skipped).
                 */
                this.nodes!.forEach(ensureDraggedNodesSnapshotted)
                this.nodes!.forEach(syncRelativeLayout)

                /**
                 * Write
                 */
                this.nodes!.forEach(resetTransformStyle)

                /**
                 * Read ==================
                 */
                // Update layout measurements of updated children
                this.pageBoxes = new Map()
                this.nodes!.forEach(updateLayout)
                this.pageBoxes = undefined

                /**
                 * Write
                 */
                // Notify listeners that the layout is updated
                this.nodes!.forEach(notifyLayoutUpdate)
            }

            this.clearAllSnapshots()

            /**
             * Manually flush any pending updates. Ideally
             * we could leave this to the following requestAnimationFrame but this seems
             * to leave a flash of incorrectly styled content.
             */
            flushFrame()
        }

        didUpdate() {
            if (!this.updateScheduled) {
                this.updateScheduled = true
                microtask.read(() => this.update())
            }
        }

        clearAllSnapshots() {
            this.pageBoxes = undefined
            this.nodes!.forEach(clearSnapshot)

            /**
             * A stack's last member can unmount while a replacement with the
             * same layoutId mounts in the same commit, so the stack (and its
             * lead) must outlive the unmount for the replacement to resume
             * from it. By now that handoff has happened, so stacks that are
             * still empty only retain unmounted nodes and can be released.
             */
            this.sharedNodes.forEach((stack, layoutId) =>
                stack.members.length
                    ? stack.removeLeadSnapshot()
                    : this.sharedNodes.delete(layoutId) && this.stacksChanged++
            )
        }

        projectionUpdateScheduled = false

        declare hasLayer?: boolean

        /**
         * Whether this node's will-change is the one it wrote for its
         * layer. Kept apart from `written`, which other writes clear.
         */
        declare wroteLayer?: boolean
        scheduleUpdateProjection() {
            if (!this.projectionUpdateScheduled) {
                this.projectionUpdateScheduled = true
                frame.preRender(this.updateProjection, false, true)
            }
        }

        scheduleCheckAfterUnmount() {
            /**
             * If the unmounting node is in a layoutGroup and did trigger a willUpdate,
             * we manually call didUpdate to give a chance to the siblings to animate.
             * Otherwise, cleanup all snapshots to prevents future nodes from reusing them.
             */
            frame.postRender(() => {
                if (this.isLayoutDirty) {
                    this.root.didUpdate()
                } else {
                    this.root.checkUpdateFailed()
                }
            })
        }

        checkUpdateFailed() {
            if (this.isUpdating) {
                this.isUpdating = false
                this.clearAllSnapshots()
            }
        }

        /**
         * This is a multi-step process as shared nodes might be of different depths. Nodes
         * are sorted by depth order, so we need to resolve the entire tree before moving to
         * the next step.
         */
        updateProjection() {
            this.projectionUpdateScheduled = false

            isSharing = 0
            this.nodes!.forEach(holdSharedAncestors)
            isSharing || heldAncestors.forEach(releaseAncestor)
            this.nodes!.forEach(propagateDirtyNodes)
            this.nodes!.forEach(resolveTargetDelta)
            this.nodes!.forEach(calcProjection)

            /**
             * Give the nodes that start to move a layer each, if they fit
             * the layer budget.
             */
            layers = compositorLayers
            this.nodes!.forEach(finishFrame)
            if (starting.length) {
                const { x, y } = this.scroll?.offset || { x: 0, y: 0 }
                const { innerWidth, innerHeight } = window
                const inView = starting.filter(
                    (node) =>
                        (node.hasLayer = isInView(
                            node,
                            x,
                            y,
                            innerWidth,
                            innerHeight
                        ))
                )
                layers + inView.length > layerBudget() &&
                    inView.forEach((node) => (node.hasLayer = false))
                starting.length = 0
            }

            /**
             * Record this frame's debug counts, if recordStats() is running.
             */
            statsBuffer.countProjection?.()
        }

        /**
         * Update measurements
         */
        updateSnapshot() {
            if (this.snapshot || !this.instance) return

            const snapshot = this.measure()
            const { x, y } = snapshot.measuredBox
            if (!calcLength(x) && !calcLength(y)) return

            this.snapshot = snapshot

            /**
             * A paused or stopped animation hands on no velocity.
             */
            const isRunning = this.currentAnimation?.state === "running"
            const { visualElement } = this.options

            /**
             * Record how fast the element is moving when it's measured, so
             * the next layout animation can start at the same speed.
             */
            if (
                isRunning ||
                visualElement?.getValue("x") ||
                visualElement?.getValue("y")
            ) {
                const edges = isRunning && this.animationEdges
                /**
                 * How fast its progress is moving, in progress (0-1) per
                 * second. A spring knows. Otherwise it's worked out from the
                 * value's last two frames, as its own getVelocity() reads 0
                 * once the last frame is 30ms old, which a slow frame or a
                 * long render before this snapshot can pass. NaN before its
                 * second frame.
                 */
                const value = this.motionValue as any
                const [progressVelocity, impulseVelocity = 0] = (
                    (isRunning && this.impulse?.[1]()) ||
                    []
                ).map((v) => (v * this.currentAnimation!.speed) / 1000)
                const progress =
                    (isRunning &&
                        (progressVelocity ??
                            (value?.current - value?.prevFrameValue) /
                                (value?.updatedAt - value?.prevUpdatedAt))) ||
                    0
                /**
                 * An edge's velocity: its share of the progress, and what's
                 * left of the velocity it started with.
                 */
                const getVelocity = (distance: number, start: any, i: number) =>
                    distance * progress + (start?.[i] || 0) * impulseVelocity

                /**
                 * A child moving inside its parent hands on only its
                 * velocity relative to the parent.
                 */
                if (isRunning && this.relativeTarget) {
                    const from = toEdges(this.relativeTargetOrigin!)
                    this.snapshot.relativeVelocity = (
                        this.relativeLayout ? toEdges(this.relativeLayout) : []
                    ).map((to, i) =>
                        getVelocity(to - from[i], this.relativeStart, i)
                    )
                }
                const velocity = [0, 1, 2, 3, 4, 5].map(
                    (i) =>
                        (i < 4
                            ? edges &&
                              getVelocity(-edges[i], this.startVelocity, i)
                            : visualElement
                                  ?.getValue(i < 5 ? "x" : "y")
                                  ?.getVelocity()) || 0
                )
                if (velocity.some(Boolean)) this.snapshot.velocity = velocity
            }
        }

        updateLayout() {
            if (!this.instance) return

            this.updateScroll()

            if (
                !(this.options.alwaysMeasureLayout && this.isLead()) &&
                !this.isLayoutDirty
            ) {
                return
            }

            /**
             * When a node is mounted, it simply resumes from the prevLead's
             * snapshot instead of taking a new one, but the ancestors scroll
             * might have updated while the prevLead is unmounted. We need to
             * update the scroll again to make sure the layout we measure is
             * up to date.
             */
            if (this.resumeFrom && !this.resumeFrom.instance) {
                for (let i = 0; i < this.path.length; i++) {
                    const node = this.path[i]
                    node.updateScroll()
                }
            }

            const prevLayout = this.layout
            this.layout = this.measure(false)
            if (!this.layoutCorrected) this.layoutCorrected = createBox()
            this.isLayoutDirty = false
            this.projectionDelta = undefined
            this.notifyListeners("measure", this.layout.layoutBox)

            const { visualElement } = this.options
            visualElement?.notify(
                "LayoutMeasure",
                this.layout.layoutBox,
                prevLayout?.layoutBox
            )
        }

        updateScroll(phase: Phase = "measure") {
            const { scroll, instance } = this
            const { animationId } = this.root

            if (
                this.options.layoutScroll &&
                instance &&
                !(
                    scroll &&
                    scroll.animationId === animationId &&
                    scroll.phase === phase
                )
            ) {
                const isRoot = checkIsScrollRoot(instance)
                this.scroll = {
                    animationId,
                    phase,
                    isRoot,
                    offset: measureScroll(instance),
                    wasRoot: scroll ? scroll.isRoot : isRoot,
                }
            }
        }

        resetTransform() {
            if (!resetTransform) return

            const isResetRequested =
                this.isLayoutDirty ||
                this.shouldResetTransform ||
                this.options.alwaysMeasureLayout

            isResetRequested && demoteTransforms(this)

            const hasProjection =
                this.projectionDelta && !isDeltaZero(this.projectionDelta)

            const transformTemplate = this.getTransformTemplate()
            const transformTemplateValue = transformTemplate
                ? transformTemplate(this.latestValues, "")
                : undefined

            const transformTemplateHasChanged =
                transformTemplateValue !== this.prevTransformTemplateValue

            if (
                isResetRequested &&
                this.instance &&
                (hasProjection ||
                    hasTransform(this.latestValues) ||
                    transformTemplateHasChanged)
            ) {
                resetTransform(this.instance, transformTemplateValue)
                this.shouldResetTransform = false
                this.scheduleRender()
            }
        }

        measure(removeTransform = true) {
            const pageBox = this.measurePageBox()

            const layoutBox = this.removeElementScroll(pageBox)

            /**
             * Measurements taken during the pre-render stage
             * still have transforms applied so we remove them
             * via calculation.
             */
            if (removeTransform) this.removeTransform(layoutBox)

            roundBox(layoutBox)

            return {
                animationId: this.root.animationId,
                measuredBox: pageBox,
                layoutBox,
                latestValues: {},
                source: this.id,
            }
        }

        measurePageBox() {
            const { visualElement } = this.options
            if (!visualElement) return createBox()

            const box = visualElement.measureViewportBox()

            const wasInScrollRoot =
                this.scroll?.wasRoot || this.path.some(checkNodeWasScrollRoot)

            if (!wasInScrollRoot) {
                // Remove viewport scroll to give page-relative coordinates
                const { scroll } = this.root
                if (scroll) {
                    translateAxis(box.x, scroll.offset.x)
                    translateAxis(box.y, scroll.offset.y)
                }
            }

            return box
        }

        removeElementScroll(box: Box): Box {
            const boxWithoutScroll = createBox()
            copyBoxInto(boxWithoutScroll, box)

            if (this.scroll?.wasRoot) {
                return boxWithoutScroll
            }

            /**
             * Performance TODO: Keep a cumulative scroll offset down the tree
             * rather than loop back up the path.
             */
            for (let i = 0; i < this.path.length; i++) {
                const node = this.path[i]
                const { scroll, options } = node

                if (node !== this.root && scroll && options.layoutScroll) {
                    /**
                     * If this is a new scroll root, we want to remove all previous scrolls
                     * from the viewport box.
                     */
                    if (scroll.wasRoot) {
                        copyBoxInto(boxWithoutScroll, box)
                    }

                    translateAxis(boxWithoutScroll.x, scroll.offset.x)
                    translateAxis(boxWithoutScroll.y, scroll.offset.y)
                }
            }

            return boxWithoutScroll
        }

        applyTransform(
            box: Box,
            transformOnly = false,
            output?: Box,
            skipOwnTransform?: boolean,
            start = 0
        ): Box {
            const withTransforms = output || createBox()
            copyBoxInto(withTransforms, box)
            for (let i = start; i < this.path.length; i++) {
                const node = this.path[i]

                if (
                    !transformOnly &&
                    node.options.layoutScroll &&
                    node.scroll &&
                    node !== node.root
                ) {
                    translateAxis(withTransforms.x, -node.scroll.offset.x)
                    translateAxis(withTransforms.y, -node.scroll.offset.y)
                }

                if (!hasTransform(node.latestValues)) continue
                transformBox(
                    withTransforms,
                    node.latestValues,
                    node.layout?.layoutBox
                )
            }

            if (!skipOwnTransform && hasTransform(this.latestValues)) {
                transformBox(
                    withTransforms,
                    this.latestValues,
                    this.layout?.layoutBox
                )
            }

            return withTransforms
        }

        /**
         * Remove the transforms of this node and its ancestors from a box.
         *
         * This is a mutative operation.
         */
        removeTransform(box: Box) {
            for (let i = 0; i < this.path.length; i++) {
                const node = this.path[i]
                if (!hasTransform(node.latestValues)) continue

                let sourceBox: Box | undefined

                if (node.instance) {
                    hasScale(node.latestValues) && node.updateSnapshot()

                    /**
                     * In a measuring pass, nothing moves an ancestor
                     * between its children's measurements, so it's
                     * measured once for all of them.
                     */
                    const { pageBoxes } = this.root
                    sourceBox = pageBoxes?.get(node)
                    if (!sourceBox) {
                        sourceBox = node.measurePageBox()
                        pageBoxes?.set(node, sourceBox)
                    }
                }

                removeBoxTransforms(
                    box,
                    node.latestValues,
                    node.snapshot?.layoutBox,
                    sourceBox
                )
            }

            if (hasTransform(this.latestValues)) {
                removeBoxTransforms(box, this.latestValues)
            }

            return box
        }

        setTargetDelta(delta: Delta) {
            this.targetDelta = delta
            this.root.scheduleUpdateProjection()
            this.isProjectionDirty = true
        }

        setOptions(options: ProjectionNodeOptions) {
            this.options = { ...this.options, ...options }
            this.addLayoutListener()
            joinTree(this)
        }

        clearMeasurements() {
            this.scroll = undefined
            this.layout = undefined
            this.snapshot = undefined
            this.prevTransformTemplateValue = undefined
            this.targetDelta = undefined
            this.target = undefined
            this.isLayoutDirty = false
        }

        forceRelativeParentToResolveTarget() {
            const { relativeParent } = this

            /**
             * If the parent target isn't up-to-date, force it to update.
             * This is an unfortunate de-optimisation as it means any updating relative
             * projection will cause all the relative parents to recalculate back
             * up the tree.
             */
            relativeParent &&
                relativeParent.resolvedRelativeTargetAt !==
                    frameData.timestamp &&
                relativeParent.resolveTargetDelta(true)
        }

        /**
         * Frame calculations
         */
        resolvedRelativeTargetAt: number = 0.0

        /**
         * Whether the parent's projection changed this frame in a way that
         * changes this node's.
         */
        isParentDirty = false

        /**
         * Whether the target changed size, or the layout it's drawn from
         * did, when the target was last resolved.
         */
        hasResized = true
        resolveTargetDelta(forceRecalculation = false) {
            /**
             * Once the dirty status of nodes has been spread through the tree, we also
             * need to check if we have a shared node of a different depth that has itself
             * been dirtied.
             */
            const lead = this.getLead()
            this.isProjectionDirty ||= lead.isProjectionDirty
            this.isTransformDirty ||= lead.isTransformDirty
            this.isSharedProjectionDirty ||= lead.isSharedProjectionDirty

            const isShared = !!this.resumingFrom || this !== lead

            /**
             * We don't use transform for this step of processing so we don't
             * need to check whether any nodes have changed transform.
             */
            const { parent, projectionDelta, latestValues } = this

            /**
             * A node that keeps its place in an animating parent draws the
             * same transform wherever the parent goes, until the parent's
             * size or its own transform origin changes. A scaled node isn't
             * skipped, as its origin point places its children. Nor are
             * nodes and parents with a layoutId, as they can project into
             * another node's target.
             */
            this.isParentDirty = !!(
                parent?.isProjectionDirty &&
                (this.options.layoutId ||
                    parent.options.layoutId ||
                    !parent.currentAnimation ||
                    !this.target ||
                    !this.relativeTarget ||
                    this.relativeParent !== parent ||
                    parent.hasResized ||
                    projectionDelta?.x.scale !== 1 ||
                    projectionDelta.y.scale !== 1 ||
                    projectionDelta.x.origin !==
                        (latestValues.originX ?? 0.5) ||
                    projectionDelta.y.origin !== (latestValues.originY ?? 0.5))
            )

            const canSkip = !(
                forceRecalculation ||
                (isShared && this.isSharedProjectionDirty) ||
                this.isProjectionDirty ||
                this.isParentDirty ||
                this.attemptToResolveRelativeTarget ||
                this.root.updateBlockedByResize
            )

            if (canSkip) {
                /**
                 * Two updates can share a timestamp, so the target from the
                 * first mustn't pass as resolved in the second.
                 */
                this.resolvedRelativeTargetAt = 0
                return
            }

            this.hasResized = true

            const { layout, layoutId } = this.options

            /**
             * If we have no layout, we can't perform projection, so early return
             */
            if (!this.layout || !(layout || layoutId)) return

            this.resolvedRelativeTargetAt = frameData.timestamp

            /**
             * Only looked up when it's used below, as it can walk far up
             * the tree. Once an animation has started, it isn't.
             */
            const relativeParent =
                this.attemptToResolveRelativeTarget ||
                !(this.targetDelta || this.relativeTarget)
                    ? this.getClosestProjectingParent()
                    : undefined

            /**
             * If we don't have a targetDelta but do have a layout, we can attempt to resolve
             * a relativeParent. This will allow a component to perform scale correction
             * even if no animation has started.
             */
            if (!this.targetDelta && !this.relativeTarget) {
                if (
                    this.options.layoutAnchor !== false &&
                    relativeParent?.layout
                ) {
                    this.createRelativeTarget(
                        relativeParent,
                        this.layout.layoutBox,
                        relativeParent.layout.layoutBox
                    )
                } else {
                    this.removeRelativeTarget()
                }
            }

            /**
             * If we have no relative target or no target delta our target isn't valid
             * for this frame.
             */
            if (!this.relativeTarget && !this.targetDelta) return

            /**
             * Lazy-init target data structure
             */
            this.target ||= createBox()
            const width = calcLength(this.target.x)
            const height = calcLength(this.target.y)

            /**
             * If we've got a relative box for this component, resolve it into a target relative to the parent.
             */
            if (
                this.relativeTarget &&
                this.relativeTargetOrigin &&
                this.relativeParent?.target
            ) {
                this.forceRelativeParentToResolveTarget()

                calcRelativeBox(
                    this.target,
                    this.relativeTarget,
                    this.relativeParent.target,
                    this.options.layoutAnchor || undefined
                )

                /**
                 * If we've only got a targetDelta, resolve it into a target
                 */
            } else if (this.targetDelta) {
                if (this.resumingFrom) {
                    /**
                     * Own transforms are applied later, in applyTransformsToTarget,
                     * so only apply ancestor transforms here or they'd be doubled.
                     */
                    this.applyTransform(
                        this.layout.layoutBox,
                        false,
                        this.target,
                        true
                    )
                } else {
                    copyBoxInto(this.target, this.layout.layoutBox)
                }

                applyBoxDelta(this.target, this.targetDelta)
            } else {
                /**
                 * If no target, use own layout as target
                 */
                copyBoxInto(this.target, this.layout.layoutBox)
            }

            /**
             * The lengths of a box that only moves differ by rounding.
             */
            this.hasResized =
                !projectionDelta ||
                !isNear(calcLength(this.target.x), width, 1e-6) ||
                !isNear(calcLength(this.target.y), height, 1e-6)

            /**
             * If we've been told to attempt to resolve a relative target, do so.
             */
            if (this.attemptToResolveRelativeTarget) {
                this.attemptToResolveRelativeTarget = false

                if (
                    this.options.layoutAnchor !== false &&
                    relativeParent &&
                    (!relativeParent.resumingFrom === !this.resumingFrom ||
                        /**
                         * Shared layout animations within a layoutRoot
                         * animate relative to it.
                         */
                        (relativeParent.options.layoutRoot &&
                            !relativeParent.resumingFrom)) &&
                    !relativeParent.options.layoutScroll &&
                    relativeParent.target &&
                    this.animationProgress !== 1
                ) {
                    this.createRelativeTarget(
                        relativeParent,
                        this.target,
                        relativeParent.target
                    )
                } else {
                    this.relativeParent = this.relativeTarget = undefined
                }
            }

            /**
             * Increase debug counter for resolved target deltas
             */
            statsBuffer.countProjection?.(1) // calculatedTargetDeltas
        }

        getClosestProjectingParent() {
            if (
                !this.parent ||
                hasScale(this.parent.latestValues) ||
                has2DTranslate(this.parent.latestValues)
            ) {
                return undefined
            }

            if (this.parent.isProjecting()) {
                return this.parent
            } else {
                return this.parent.getClosestProjectingParent()
            }
        }

        isProjecting() {
            return !!(
                (this.relativeTarget ||
                    this.targetDelta ||
                    this.options.layoutRoot) &&
                this.layout
            )
        }

        createRelativeTarget(
            relativeParent: IProjectionNode,
            layout: Box,
            parentLayout: Box
        ) {
            this.relativeParent = relativeParent
            this.forceRelativeParentToResolveTarget()
            this.relativeTarget = createBox()
            this.relativeTargetOrigin = createBox()
            calcRelativePosition(
                this.relativeTargetOrigin,
                layout,
                parentLayout,
                this.options.layoutAnchor || undefined
            )

            copyBoxInto(this.relativeTarget, this.relativeTargetOrigin)
        }

        removeRelativeTarget() {
            this.relativeParent = this.relativeTarget = undefined
        }

        hasProjected: boolean = false

        /**
         * The visibility, opacity, pointerEvents, transformOrigin and layer
         * this node last wrote, so unchanged ones aren't written again each frame.
         * Its element's node clears it before any other write reaches the
         * element, and a new instance starts it afresh.
         */
        written: ResolvedValues = {}

        /**
         * Before its element's node flushes: queue the keys the projection
         * can write over, if only the projection asked for the flush. If
         * anything else will be written to the element, forget what was
         * last written, so it's all written again.
         */
        prepareFlush(node: any) {
            if (node.isProjectionPending) {
                node.isProjectionPending = false
                node.isAllPending || node.queueAll(isProjectionStyle)
            }
            if (node.numPending || node.isAllPending) this.written = {}
        }

        calcProjection() {
            const lead = this.getLead()
            const isShared = !!this.resumingFrom || this !== lead

            /**
             * We can't skip if:
             * - This is a normal layout animation and this node is dirty, or
             *   its nearest projecting parent is and doesn't just carry it.
             * - This is a shared layout animation and this node's shared
             *   projection or transform is dirty.
             * - We have resolved the target this frame, as we must recalculate
             *   the projection to ensure it visually represents the internal
             *   calculations.
             */
            if (
                !(
                    this.isProjectionDirty ||
                    this.isParentDirty ||
                    (isShared &&
                        (this.isSharedProjectionDirty ||
                            this.isTransformDirty)) ||
                    this.resolvedRelativeTargetAt === frameData.timestamp
                )
            )
                return

            const { layout, layoutId } = this.options

            /**
             * If this section of the tree isn't animating we can
             * delete our target sources for the following frame.
             */
            this.isTreeAnimating = !!(
                this.parent?.isTreeAnimating ||
                this.currentAnimation ||
                this.pendingAnimation
            )
            if (!this.isTreeAnimating) {
                this.targetDelta = this.relativeTarget = undefined
            }

            if (!this.layout || !(layout || layoutId)) return

            /**
             * Reset the corrected box with the latest values from box, as we're then going
             * to perform mutative operations on it.
             */
            copyBoxInto(this.layoutCorrected, this.layout.layoutBox)

            /**
             * Record previous tree scales before updating.
             */
            const prevTreeScaleX = this.treeScale.x
            const prevTreeScaleY = this.treeScale.y
            /**
             * Apply all the parent deltas to this box to produce the corrected box. This
             * is the layout box, as it will appear on screen as a result of the transforms of its parents.
             *
             * A shared target is usually in page space, so ancestor transforms are applied
             * too. But a target relative to a parent that isn't itself shared (like a
             * layoutRoot) is in that parent's layout space. So the transforms of the
             * parent and its ancestors, which move both elements alike, are skipped,
             * but those of other ancestors (between it and either element) apply.
             */
            applyTreeDeltas(
                this.layoutCorrected,
                this.treeScale,
                this.path,
                isShared &&
                    (lead.relativeTarget && !lead.relativeParent!.resumingFrom
                        ? lead.relativeParent
                        : true)
            )

            /**
             * If this layer needs to perform scale correction but doesn't have a target,
             * use the layout as the target.
             */
            if (
                lead.layout &&
                !lead.target &&
                (this.treeScale.x !== 1 || this.treeScale.y !== 1)
            ) {
                lead.target = lead.layout.layoutBox
            }

            const { target } = lead

            if (!target) {
                /**
                 * If we don't have a target to project into, but we were previously
                 * projecting, we want to remove the stored transform and schedule
                 * a render to ensure the elements reflect the removed transform.
                 */
                if (this.prevProjectionDelta) {
                    this.createProjectionDeltas()
                    this.scheduleRender()
                }

                return
            }

            const isNew = !this.projectionDelta || !this.prevProjectionDelta
            if (isNew) this.createProjectionDeltas()

            /**
             * Swap the two deltas, to keep the last frame's to compare with
             * and write over the one before.
             */
            const prevDelta = this.projectionDelta!
            const delta = (this.projectionDelta = this.prevProjectionDelta!)
            this.prevProjectionDelta = prevDelta

            /**
             * Update the delta between the corrected box and the target box before user-set transforms were applied.
             * This will allow us to calculate the corrected borderRadius and boxShadow to compensate
             * for our layout reprojection, but still allow them to be scaled correctly by the user.
             * It might be that to simplify this we may want to accept that user-set scale is also corrected
             * and we wouldn't have to keep and calc both deltas, OR we could support a user setting
             * to allow people to choose whether these styles are corrected based on just the
             * layout reprojection or the final bounding box.
             */
            calcBoxDelta(delta, this.layoutCorrected, target, this.latestValues)

            if (
                isNew ||
                this.treeScale.x !== prevTreeScaleX ||
                this.treeScale.y !== prevTreeScaleY ||
                !axisDeltaEquals(delta.x, prevDelta.x) ||
                !axisDeltaEquals(delta.y, prevDelta.y)
            ) {
                this.hasProjected = true
                this.scheduleRender()
                this.notifyListeners("projectionUpdate", target)
            }

            /**
             * Increase debug counter for recalculated projections
             */
            statsBuffer.countProjection?.(2) // calculatedProjections
        }

        isVisible = true
        hide() {
            this.isVisible = false
            // TODO: Schedule render
        }
        show() {
            this.isVisible = true
            // TODO: Schedule render
        }

        scheduleRender(notifyAll = true) {
            /**
             * A flush of the projection and the keys it can write over,
             * not of every key. Before mount there's nothing to write to.
             */
            const ve = this.options.visualElement
            if (ve?.current) {
                ve.isProjectionPending = true
                ve.requestFlush()
            }
            if (notifyAll) {
                this.getStack()?.scheduleRender()
            }
            if (this.resumingFrom && !this.resumingFrom.instance) {
                this.resumingFrom = undefined
            }
        }

        createProjectionDeltas() {
            this.prevProjectionDelta = createDelta()
            this.projectionDelta = createDelta()
        }

        /**
         * Animation
         */
        animationValues?: ResolvedValues

        /**
         * The crossfade a shared animation started: the other element's
         * values, whether opacity crossfades, whether this is the stack's
         * only member, and the progress it last mixed to.
         */
        crossfade?: [ResolvedValues, boolean, boolean, number]
        pendingAnimation?: Process
        currentAnimation?: AnimationPlaybackControlsWithThen
        mixTargetDelta: (progress: number) => void
        animationProgress = 0

        /**
         * Layout velocity.
         * animationEdges are the offsets (px) of the x min, x max, y min and
         * y max edges from the layout at the start of the animation.
         * startVelocity is what the animation starts with: one progress
         * velocity for a curved path, or a velocity (px/s) for each edge.
         * relativeStart is the start velocity of each edge inside the
         * parent, and relativeLayout where the animation ends inside it.
         * impulse is how far 1px/s of start velocity has moved an edge so
         * far, and a function that returns the velocity of a spring's
         * progress and of its response to 1000px/s, per second of animation.
         */
        animationEdges?: number[]
        startVelocity?: number | number[]
        relativeStart?: number[]
        relativeLayout?: Box
        impulse?: [number, () => number[]]

        setAnimationOrigin(
            delta: Delta,
            hasOnlyRelativeTargetChanged: boolean = false,
            pathFn?: MotionPath
        ) {
            const snapshot = this.snapshot
            const snapshotLatestValues = snapshot ? snapshot.latestValues : {}
            const mixedValues = { ...this.latestValues }

            const targetDelta = createDelta()
            if (!this.relativeParent?.options.layoutRoot) {
                this.relativeTarget = this.relativeTargetOrigin = undefined
            }
            this.attemptToResolveRelativeTarget = !hasOnlyRelativeTargetChanged

            const relativeLayout = (this.relativeLayout = createBox())

            const isSharedLayoutAnimation =
                snapshot?.source !== this.layout?.source
            const stack = this.getStack()
            const isOnlyMember = !stack || stack.members.length <= 1
            const shouldCrossfadeOpacity =
                isSharedLayoutAnimation &&
                !isOnlyMember &&
                this.options.crossfade !== false &&
                !this.path.some(hasOpacityCrossfade)

            /**
             * A relayout mid-crossfade measures this element against itself,
             * so it isn't shared, but the crossfade isn't done (even if the
             * other element has gone). It carries on along the same curves,
             * from the progress it reached, over this animation.
             */
            const resumed =
                !isSharedLayoutAnimation &&
                this.animationValues &&
                this.crossfade
            const crossfade: [ResolvedValues, boolean, boolean, number] =
                resumed
                    ? [...resumed]
                    : [
                          snapshotLatestValues,
                          shouldCrossfadeOpacity,
                          isOnlyMember,
                          0,
                      ]
            const from = crossfade[3]
            this.crossfade =
                isSharedLayoutAnimation || resumed ? crossfade : undefined

            this.animationProgress = 0

            let prevRelativeTarget: Box

            // The path decides whether the layout shift is worth curving
            // (distance floor) and resolves the interpolator from the delta.
            const interpolate: PathInterpolator | undefined =
                pathFn?.interpolateProjection(delta)

            const box = this.layout?.layoutBox
            let edges =
                box &&
                toEdges(box).map((edge, i) => {
                    const { translate, scale, originPoint } =
                        delta[i < 2 ? "x" : "y"]
                    return (edge - originPoint) * (scale - 1) + translate
                })
            /**
             * A zero-length layout axis has no finite edge offsets.
             */
            if (!edges?.every(isFinite)) edges = undefined
            this.animationEdges = edges
            this.startVelocity = this.impulse = this.relativeStart = undefined

            /**
             * A shared snapshot is measured with the old element's own
             * transforms (like x/y from drag), so it hands their velocity on
             * too. Otherwise those values keep animating themselves.
             */
            const velocity = snapshot?.velocity
            /**
             * A child that wasn't moving inside an animating parent before
             * moved in page space, so that is its relative velocity.
             */
            const relative = snapshot?.relativeVelocity || velocity
            if (
                relative?.slice(0, 4).some(Boolean) &&
                this.getClosestProjectingParent()
            ) {
                this.relativeStart = relative
            }
            if (velocity && edges) {
                const v = velocity
                    .slice(0, 4)
                    .map(
                        (edge, i) =>
                            edge +
                            (isSharedLayoutAnimation
                                ? velocity[4 + (i >> 1)]
                                : 0)
                    )
                if (v.some(Boolean)) {
                    this.startVelocity = interpolate
                        ? pointToProgressVelocity(
                              delta.x.translate,
                              delta.y.translate,
                              { x: (v[0] + v[1]) / 2, y: (v[2] + v[3]) / 2 }
                          )
                        : v
                }
            }

            this.mixTargetDelta = (latest: number) => {
                const progress = latest / 1000
                const point = interpolate?.(progress)
                const impulse = this.impulse?.[0]

                for (let i = 0; i < 2; i++) {
                    const axis = i ? "y" : "x"
                    const output = targetDelta[axis]
                    mixAxisDeltaLinear(output, delta[axis], progress)

                    /**
                     * Springs are linear, so each edge's own velocity adds
                     * the impulse response on top of the mix.
                     */
                    if (impulse !== undefined && this.startVelocity) {
                        const { min, max } = this.layout!.layoutBox[axis]
                        const length = max - min
                        const v = this.startVelocity as number[]
                        const minOffset = v[i * 2] * impulse
                        const maxOffset = v[i * 2 + 1] * impulse
                        const { scale } = output
                        if (length) {
                            output.scale = Math.max(
                                0,
                                scale + (maxOffset - minOffset) / length
                            )
                        }
                        output.translate +=
                            minOffset -
                            (min - output.originPoint) * (output.scale - scale)
                    }
                }

                if (point) {
                    targetDelta.x.translate = point.x
                    targetDelta.y.translate = point.y
                }

                this.setTargetDelta(targetDelta)

                if (
                    this.relativeTarget &&
                    this.relativeTargetOrigin &&
                    this.layout &&
                    this.relativeParent?.layout
                ) {
                    calcRelativePosition(
                        relativeLayout,
                        this.layout.layoutBox,
                        this.relativeParent.layout.layoutBox,
                        this.options.layoutAnchor || undefined
                    )
                    const from = this.relativeTargetOrigin
                    const to = relativeLayout
                    /**
                     * A child mixes its place in its parent by progress,
                     * so a nested tree moves as one.
                     */
                    mixBox(this.relativeTarget, from, to, progress)

                    const start = this.relativeStart
                    if (impulse && start) {
                        const { x, y } = this.relativeTarget
                        x.min += start[0] * impulse
                        x.max += start[1] * impulse
                        y.min += start[2] * impulse
                        y.max += start[3] * impulse
                    }

                    /**
                     * If this is an unchanged relative target we can consider the
                     * projection not dirty.
                     */
                    if (
                        prevRelativeTarget &&
                        boxEquals(this.relativeTarget, prevRelativeTarget)
                    ) {
                        this.isProjectionDirty = false
                    }

                    if (!prevRelativeTarget) prevRelativeTarget = createBox()
                    copyBoxInto(prevRelativeTarget, this.relativeTarget)
                }

                if (this.crossfade === crossfade) {
                    this.animationValues = mixedValues

                    mixValues(
                        mixedValues,
                        crossfade[0],
                        this.latestValues,
                        (crossfade[3] = from + (1 - from) * progress),
                        crossfade[1],
                        crossfade[2]
                    )
                }

                if (point?.rotate !== undefined) {
                    // Dedicated `pathRotation` channel, not `rotate`, so an
                    // animating `rotate` is composed with, never clobbered.
                    if (!this.animationValues)
                        this.animationValues = mixedValues
                    this.animationValues.pathRotation = point.rotate
                }

                /**
                 * setTargetDelta has scheduled the projection, which
                 * schedules a render if it changes. Mixed values change
                 * what's rendered without it.
                 */
                this.animationValues && this.scheduleRender()

                this.animationProgress = progress
            }

            this.mixTargetDelta(this.options.layoutRoot ? 1000 : 0)
        }

        motionValue?: MotionValue<number>
        startAnimation(options: ValueAnimationOptions<number>) {
            this.notifyListeners("animationStart")

            const isSpring = options.type === "spring"

            /**
             * The transition the node was given, which it's cleared of once
             * it's notified of its layout update.
             */
            const { transition: clockKey } = this.options
            this.currentAnimation?.stop()
            this.resumingFrom?.currentAnimation?.stop()
            if (this.resumingFrom) this.resumingFrom.impulse = undefined

            this.pendingAnimation && cancelFrame(this.pendingAnimation)

            /**
             * Start the animation in the next frame to have a frame with progress 0,
             * where the target is the same as when the animation started, so we can
             * calculate the relative positions correctly for instant transitions.
             */
            this.pendingAnimation = frame.update(() => {
                globalProjectionState.hasAnimatedSinceResize = true

                this.motionValue ||= motionValue(0)
                this.motionValue.jump(0, false)

                /**
                 * A duration spring ignores velocity, like in animate(), so
                 * it ends on time.
                 */
                const velocity = this.startVelocity

                let transition: any = options
                let mainVelocity = 0

                if (isSpring) {
                    /**
                     * With mass: "auto", mass comes from the element's own
                     * size.
                     */
                    if (options.mass === "auto") {
                        const box = this.layout?.layoutBox
                        transition = resolveAutoMass(
                            options,
                            box &&
                                Math.sqrt(calcLength(box.x) * calcLength(box.y))
                        )
                    }
                    /**
                     * Only springs take a velocity. A tween keeps one
                     * driver, so its controls (pause, time) reach it all.
                     */
                    if (!options.repeat) {
                        if (typeof velocity === "number") {
                            mainVelocity = velocity
                        } else {
                            /**
                             * The response to 1000 px/s runs next to the main
                             * spring, and each edge adds its share of it, so
                             * an edge that doesn't move keeps still, and a
                             * thrown element keeps its size. One generator
                             * steps both, so one animation drives them and
                             * its controls reach them.
                             *
                             * A spring that starts from rest also hands on
                             * the exact velocity it has when interrupted. A
                             * parent and child that move against each other
                             * only cancel out if both do.
                             */
                            transition = {
                                ...transition,
                                type: (o: any) => {
                                    const main = spring(o)
                                    /**
                                     * The fastest start velocity (px/s) of
                                     * any edge, which the response is
                                     * scaled by.
                                     */
                                    const fastest = Math.max(
                                        ...[
                                            ...((velocity as number[]) || []),
                                            ...(this.relativeStart || []),
                                        ].map(Math.abs)
                                    )
                                    /**
                                     * The response is never cut short, as
                                     * an edge takes a share of it that can
                                     * be larger than 1. It comes to rest
                                     * with the main spring once the fastest
                                     * edge's share is within the rest
                                     * thresholds, in px, like a spring of
                                     * its own would.
                                     */
                                    const kick =
                                        fastest > 0 &&
                                        spring({
                                            ...o,
                                            keyframes: [0, 0],
                                            velocity: 1000,
                                            restDelta: 0,
                                            restSpeed: 0,
                                        })
                                    const share = fastest / 1000
                                    const restDelta = o.restDelta || 0.5
                                    const restSpeed = o.restSpeed || 2
                                    let time = 0
                                    const getVelocity = () => [
                                        main.velocity!(time),
                                        kick ? kick.velocity!(time) : 0,
                                    ]
                                    const generator = {
                                        calculatedDuration:
                                            main.calculatedDuration,
                                        next: (t: number) => {
                                            const state = main.next((time = t))
                                            const added = kick && kick.next(t)
                                            this.impulse = [
                                                added ? added.value / 1000 : 0,
                                                getVelocity,
                                            ]
                                            if (
                                                added &&
                                                (Math.abs(added.value * share) >
                                                    restDelta ||
                                                    Math.abs(
                                                        kick.velocity!(t) *
                                                            share
                                                    ) > restSpeed)
                                            ) {
                                                state.done = false
                                            }
                                            return state
                                        },
                                    }

                                    /**
                                     * Measure the duration now, then go back
                                     * to the start, so a delay shows the
                                     * start and hands on the velocity it
                                     * has there, not at the end.
                                     */
                                    if (kick || main.calculatedDuration == null) {
                                        generator.calculatedDuration =
                                            calcGeneratorDuration(generator)
                                    }
                                    generator.next(0)
                                    return generator
                                },
                            }
                        }
                    }
                }

                /**
                 * Each node's progress is a track of an animation that the
                 * layout animations starting in this frame share, so they
                 * run on one clock. Each has its own transition and
                 * completes, or is stopped, by itself.
                 */
                this.motionValue.run(
                    startValueAnimation(
                        getLayoutClock(clockKey),
                        "",
                        this.motionValue,
                        [0, 1000],
                        {
                            ...transition,
                            velocity: mainVelocity,
                            isSync: true,
                            onUpdate: (latest: number) => {
                                this.mixTargetDelta(latest)
                                options.onUpdate && options.onUpdate(latest)
                            },
                            onComplete: () => {
                                options.onComplete && options.onComplete()
                                this.completeAnimation()
                            },
                        }
                    )
                )

                this.currentAnimation = this.motionValue.animation as any

                notifyLayoutAnimationStart(this.currentAnimation, this)

                if (this.resumingFrom) {
                    this.resumingFrom.currentAnimation = this.currentAnimation
                }

                this.pendingAnimation = undefined
            })
        }

        completeAnimation() {
            if (this.resumingFrom) {
                this.resumingFrom.currentAnimation = undefined
                this.resumingFrom.preserveOpacity = undefined
            }

            this.getStack()?.exitAnimationComplete()

            /**
             * Projection may not update again, so check now whether held
             * ancestors can go back to the compositor.
             */
            heldAncestors.size && this.root.scheduleUpdateProjection()

            this.resumingFrom =
                this.currentAnimation =
                this.animationValues =
                this.crossfade =
                this.impulse =
                    undefined

            this.notifyListeners("animationComplete")
        }

        finishAnimation() {
            if (this.currentAnimation) {
                this.impulse = undefined
                this.mixTargetDelta?.(animationTarget)
                this.currentAnimation.stop()
            }

            this.completeAnimation()
        }

        applyTransformsToTarget() {
            const lead = this.getLead()
            const { layout, latestValues } = lead
            let { target } = lead

            this.projectionDeltaWithTransform ||= createDelta()
            if (!target || !layout) return

            const targetWithTransforms = (lead.targetWithTransforms ||=
                createBox())

            /**
             * If we're only animating position, and this element isn't the lead element,
             * then instead of projecting into the lead box we instead want to calculate
             * a new target that aligns the two boxes but maintains the layout shape.
             */
            if (
                this !== lead &&
                this.layout &&
                shouldAnimatePositionOnly(
                    this.options.animationType,
                    this.layout.layoutBox,
                    layout.layoutBox
                )
            ) {
                const { layoutBox } = this.layout
                const leadTarget = target
                target = this.target || createBox()
                alignAxis(target.x, leadTarget.x, layoutBox.x)
                alignAxis(target.y, leadTarget.y, layoutBox.y)
            }

            copyBoxInto(targetWithTransforms, target)

            /**
             * Apply the latest user-set transforms to the targetBox to produce the targetBoxFinal.
             * This is the final box that we will then project into by calculating a transform delta and
             * applying it to the corrected box.
             */
            transformBox(targetWithTransforms, latestValues)

            /**
             * Update the delta between the corrected box and the final target box, after
             * user-set transforms are applied to it. This will be used by the renderer to
             * create a transform style that will reproject the element from its layout layout
             * into the desired bounding box.
             */
            calcBoxDelta(
                this.projectionDeltaWithTransform,
                this.layoutCorrected,
                targetWithTransforms,
                latestValues
            )
        }

        /**
         * Shared layout
         */
        // Only on the root node
        declare sharedNodes: Map<string, NodeStack>

        /**
         * Counts the changes to the root's sharedNodes, so each node can
         * keep the stack it found until they change.
         */
        stacksChanged = 0
        stack?: NodeStack
        stackId?: string
        stackVersion?: number

        registerSharedNode(layoutId: string, node: IProjectionNode) {
            if (!this.sharedNodes.has(layoutId)) {
                this.sharedNodes.set(layoutId, new NodeStack())
                this.stacksChanged++
            }

            const stack = this.sharedNodes.get(layoutId)!
            stack.add(node)

            const config = node.options.initialPromotionConfig
            node.promote({
                transition: config?.transition,
                preserveFollowOpacity: config?.shouldPreserveFollowOpacity
                    ? config.shouldPreserveFollowOpacity(node)
                    : undefined,
            })
        }

        isLead(): boolean {
            const stack = this.getStack()
            return stack ? stack.lead === this : true
        }

        getLead() {
            return this.getStack()?.lead || this
        }

        getPrevLead() {
            return this.getStack()?.prevLead
        }

        getStack() {
            const { layoutId } = this.options
            if (!layoutId) return
            const { root } = this
            if (
                this.stackId !== layoutId ||
                this.stackVersion !== root.stacksChanged
            ) {
                this.stack = root.sharedNodes.get(layoutId)
                this.stackId = layoutId
                this.stackVersion = root.stacksChanged
            }
            return this.stack
        }

        promote({
            needsReset,
            transition,
            preserveFollowOpacity,
        }: {
            needsReset?: boolean
            transition?: Transition
            preserveFollowOpacity?: boolean
        } = {}) {
            this.getStack()?.promote(this, preserveFollowOpacity)

            if (needsReset) {
                this.projectionDelta = undefined
                this.needsReset = true
            }
            if (transition) this.setOptions({ transition })
        }

        relegate(): boolean {
            return this.getStack()?.relegate(this) || false
        }

        resetSkewAndRotation() {
            const { visualElement } = this.options

            if (!visualElement) return

            /**
             * An unrolled check for rotation values. Most elements don't have any rotation and
             * skipping the loop and new object creation is 50% faster.
             * If there's no distorting values, we don't need to do any more.
             */
            const { latestValues } = visualElement
            if (!hasDistortingTransform(latestValues)) return

            const resetValues: ResolvedValues = {}

            /**
             * Record each transform that distorts the element's layout, then
             * temporarily set it to 0.
             */
            ;["z", "skew", "skewZ", ...angleTransforms].forEach((key) => {
                if (latestValues[key]) {
                    resetValues[key] = latestValues[key]
                    visualElement.setStaticValue(key, 0)
                    if (this.animationValues) this.animationValues[key] = 0
                }
            })

            // Force a render of this element to apply the transform with all skews and rotations
            // set to 0.
            visualElement.render()

            // Put back all the values we reset
            for (const key in resetValues) {
                visualElement.setStaticValue(key, resetValues[key])
                if (this.animationValues) {
                    this.animationValues[key] = resetValues[key]
                }
            }

            // Schedule a render for the next frame. This ensures we won't visually
            // see the element with the reset rotate value applied.
            visualElement.scheduleRender()
        }

        applyProjectionStyles(
            targetStyle: any, // CSSStyleDeclaration - doesn't allow numbers to be assigned to properties
            styleProp?: MotionStyle
        ) {
            if (!this.instance || this.isSVG) return

            const lead = this.getLead()

            /**
             * Without crossfade, a new lead hides the previous one, as it's
             * usually unmounting. One that gave its layoutId away keeps
             * rendering, so only hide nodes that follow another.
             */
            if (!this.isVisible && lead !== this) {
                write(this, targetStyle, "visibility", "hidden")
                setLayer(this, targetStyle, styleProp)
                return
            }

            const transformTemplate = this.getTransformTemplate()

            if (this.needsReset) {
                this.needsReset = false

                write(this, targetStyle, "visibility", "")
                write(this, targetStyle, "opacity", "")
                write(
                    this,
                    targetStyle,
                    "pointerEvents",
                    resolveMotionValue(styleProp?.pointerEvents) || ""
                )
                targetStyle.transform = transformTemplate
                    ? transformTemplate(this.latestValues, "")
                    : "none"
                setLayer(this, targetStyle, styleProp)
                return
            }

            if (!this.projectionDelta || !this.layout || !lead.target) {
                if (this.options.layoutId || this.needsShow) {
                    this.needsShow = false
                    write(this, targetStyle, "visibility", "")
                    write(
                        this,
                        targetStyle,
                        "opacity",
                        this.latestValues.opacity !== undefined
                            ? this.latestValues.opacity
                            : 1
                    )
                    write(
                        this,
                        targetStyle,
                        "pointerEvents",
                        resolveMotionValue(styleProp?.pointerEvents) || ""
                    )
                }
                if (this.hasProjected && !hasTransform(this.latestValues)) {
                    targetStyle.transform = transformTemplate
                        ? transformTemplate({}, "")
                        : "none"
                    this.hasProjected = false
                }
                setLayer(this, targetStyle, styleProp)

                return
            }

            write(this, targetStyle, "visibility", "")

            const valuesToRender = lead.animationValues || lead.latestValues

            /**
             * Without a translate or scale of its own, a lead's target with
             * its transforms is its target, so the delta into it is its
             * projection delta.
             */
            const delta =
                lead !== this ||
                hasScale(this.latestValues) ||
                has2DTranslate(this.latestValues)
                    ? (this.applyTransformsToTarget(),
                      this.projectionDeltaWithTransform!)
                    : this.projectionDelta

            let transform = buildProjectionTransform(
                delta,
                this.treeScale,
                valuesToRender
            )

            setLayer(
                this,
                targetStyle,
                styleProp,
                transform !== "none" && this.hasLayer
            )

            if (transformTemplate) {
                transform = transformTemplate(valuesToRender, transform)
            }

            targetStyle.transform = transform

            const { x, y } = this.projectionDelta
            write(
                this,
                targetStyle,
                "transformOrigin",
                x.origin === 0.5 && y.origin === 0.5
                    ? "50% 50% 0"
                    : `${x.origin * 100}% ${y.origin * 100}% 0`
            )

            write(
                this,
                targetStyle,
                "opacity",
                lead.animationValues
                    ? /**
                       * If the lead component is animating, assign this either
                       * the entering/leaving opacity.
                       */
                      lead === this
                        ? valuesToRender.opacity ??
                          this.latestValues.opacity ??
                          1
                        : this.preserveOpacity
                        ? this.latestValues.opacity
                        : valuesToRender.opacityExit
                    : /**
                     * Or we're not animating at all, set the lead component to
                     * its layout opacity and other components to hidden.
                     */
                    lead === this
                    ? valuesToRender.opacity !== undefined
                        ? valuesToRender.opacity
                        : ""
                    : valuesToRender.opacityExit !== undefined
                    ? valuesToRender.opacityExit
                    : 0
            )

            /**
             * Apply scale correction
             */
            for (const key in scaleCorrectors) {
                if (valuesToRender[key] === undefined) continue

                const { correct, applyTo, isCSSVariable } = scaleCorrectors[key]

                /**
                 * Only apply scale correction to the value if we have an
                 * active projection transform. Otherwise these values become
                 * vulnerable to distortion if the element changes size without
                 * a corresponding layout animation.
                 */
                const corrected =
                    transform === "none"
                        ? valuesToRender[key]
                        : correct(valuesToRender[key], lead)

                if (applyTo) {
                    for (let i = 0; i < applyTo.length; i++) {
                        targetStyle[applyTo[i]] = corrected
                    }
                } else if (isCSSVariable) {
                    targetStyle.setProperty(key, corrected)
                } else {
                    targetStyle[key] = corrected
                }
            }

            /**
             * Disable pointer events on follow components. This is to ensure
             * that if a follow component covers a lead component it doesn't block
             * pointer events on the lead.
             */
            if (this.options.layoutId) {
                write(
                    this,
                    targetStyle,
                    "pointerEvents",
                    lead === this
                        ? resolveMotionValue(styleProp?.pointerEvents) || ""
                        : "none"
                )
            }
        }

        clearSnapshot() {
            this.resumeFrom =
                this.snapshot =
                this.dragSnapshot =
                this.dragAncestor =
                    undefined
        }

        // Only run on root
        resetTree() {
            this.root.nodes!.forEach((node: IProjectionNode) =>
                node.currentAnimation?.stop()
            )
            this.root.nodes!.forEach(clearMeasurements)
            this.root.sharedNodes.clear()
            this.root.stacksChanged++
        }
    }
}

/**
 * Add a node to the nodes its root walks on every update and every
 * projection frame, if it takes part in layout: it has a layout option, it's
 * told its layout will update, or it's an ancestor of a node that does. So a
 * component that only animates values costs those walks nothing.
 */
function joinTree(node: IProjectionNode, force?: boolean) {
    const { options } = node

    if (
        !node.inTree &&
        (force ||
            options.layout ||
            options.layoutId ||
            options.alwaysMeasureLayout ||
            !node.parent ||
            options.visualElement?.getProps().onBeforeLayoutMeasure)
    ) {
        node.inTree = true
        node.parent && joinTree(node.parent, true)

        if (node.instance) {
            node.root!.nodes!.add(node)

            /**
             * A node that joins as it's told to update, or as an ancestor
             * of one, has missed the start of an update that's under way.
             */
            force && node.root!.isUpdating && node.resetSkewAndRotation()
        }
    }
}

/**
 * Nodes are depth-ordered, so a dragged ancestor's layout is updated before
 * its descendants'.
 */
function updateLayout(node: IProjectionNode) {
    node.updateLayout()
    followDraggedAncestor(node)
}

function notifyLayoutUpdate(node: IProjectionNode) {
    const snapshot = node.resumeFrom?.snapshot || node.snapshot

    if (
        node.isLead() &&
        node.layout &&
        snapshot &&
        node.hasListeners("didUpdate")
    ) {
        const { layoutBox: layout, measuredBox: measuredLayout } = node.layout
        const { animationType } = node.options

        const isShared = snapshot.source !== node.layout.source

        // TODO Maybe we want to also resize the layout snapshot so we don't trigger
        // animations for instance if layout="size" and an element has only changed position
        const resizeSnapshot = (box: Box, to: Box) => {
            if (animationType === "size") {
                eachAxis((axis) => {
                    const length = calcLength(box[axis])
                    box[axis].min = to[axis].min
                    box[axis].max = box[axis].min + length
                })
            } else if (animationType === "x" || animationType === "y") {
                const snapAxis = animationType === "x" ? "y" : "x"
                copyAxisInto(box[snapAxis], to[snapAxis])
            } else if (
                shouldAnimatePositionOnly(
                    animationType,
                    snapshot.layoutBox,
                    layout
                )
            ) {
                eachAxis((axis) => {
                    const length = calcLength(to[axis])
                    box[axis].max = box[axis].min + length

                    /**
                     * Ensure relative target gets resized and rerendererd
                     */
                    if (node.relativeTarget && !node.currentAnimation) {
                        node.isProjectionDirty = true
                        node.relativeTarget[axis].max =
                            node.relativeTarget[axis].min + length
                    }
                })
            }
        }

        const snapshotBox = isShared ? snapshot.measuredBox : snapshot.layoutBox
        resizeSnapshot(snapshotBox, layout)

        const layoutDelta = createDelta()

        calcBoxDelta(layoutDelta, layout, snapshot.layoutBox)
        let visualDelta = layoutDelta
        if (isShared) {
            visualDelta = createDelta()
            calcBoxDelta(
                visualDelta,
                node.applyTransform(measuredLayout, true),
                snapshotBox
            )
        }

        const hasLayoutChanged = !isDeltaZero(layoutDelta)
        let hasRelativeLayoutChanged = false

        const relativeParent = node.getClosestProjectingParent()

        /**
         * A snapshot from another element is only relative to this node's
         * relativeParent if it's a layoutRoot that contains both. A node can
         * hold one without resumeFrom, when the element it came from changed
         * layoutId but stayed mounted (see switchLayoutId), or a remix
         * layout exit cleared it (see markLayoutExit).
         */
        if (
            !isShared ||
            (relativeParent?.options.layoutRoot &&
                node.resumeFrom?.path.includes(relativeParent))
        ) {
            /**
             * If the relativeParent is itself resuming from a different element then
             * the relative snapshot is not relavent
             */
            if (relativeParent && !relativeParent.resumeFrom) {
                const { snapshot: parentSnapshot, layout: parentLayout } =
                    relativeParent

                if (parentSnapshot && parentLayout) {
                    const anchor = node.options.layoutAnchor || undefined

                    /**
                     * A shared snapshot includes the transforms of the old
                     * element's ancestors below the layoutRoot, as they
                     * aren't shared with the new element.
                     */
                    const relativeSnapshot = createBox()
                    calcRelativePosition(
                        relativeSnapshot,
                        isShared
                            ? node.resumeFrom!.applyTransform(
                                  snapshot.layoutBox,
                                  true,
                                  undefined,
                                  true,
                                  relativeParent.depth + 1
                              )
                            : snapshot.layoutBox,
                        parentSnapshot.layoutBox,
                        anchor
                    )

                    const relativeLayout = createBox()
                    calcRelativePosition(
                        relativeLayout,
                        layout,
                        parentLayout.layoutBox,
                        anchor
                    )

                    /**
                     * A shared snapshot is resized in page space, above, so
                     * resize it relative to the layoutRoot too.
                     */
                    isShared && resizeSnapshot(relativeSnapshot, relativeLayout)

                    if (!boxEqualsRounded(relativeSnapshot, relativeLayout)) {
                        hasRelativeLayoutChanged = true
                    }

                    if (relativeParent.options.layoutRoot) {
                        node.relativeTarget = relativeLayout
                        node.relativeTargetOrigin = relativeSnapshot
                        node.relativeParent = relativeParent
                    }
                }
            }
        }

        node.notifyListeners("didUpdate", {
            layout,
            snapshot,
            delta: visualDelta,
            layoutDelta,
            hasLayoutChanged,
            hasRelativeLayoutChanged,
        })
    } else if (node.isLead()) {
        node.options.onExitComplete?.()
    }

    /**
     * Clearing transition
     * TODO: Investigate why this transition is being passed in as {type: false } from Framer
     * and why we need it at all
     */
    node.options.transition = undefined
}

export function propagateDirtyNodes(node: IProjectionNode) {
    /**
     * Increase debug counter for nodes encountered this frame
     */
    statsBuffer.countProjection?.(0) // nodes

    const { parent } = node
    if (!parent) return

    /**
     * If this node isn't projecting, propagate isProjectionDirty. It will have
     * no performance impact but it will allow the next child that *is* projecting
     * but *isn't* dirty to just check its parent to see if *any* ancestor needs
     * correcting.
     */
    if (
        node.isProjectionDirty !== parent.isProjectionDirty ||
        parent.isSharedProjectionDirty
    ) {
        if (!node.isProjecting()) {
            node.isProjectionDirty = parent.isProjectionDirty
        } else if (!node.relativeTarget) {
            /**
             * A target that isn't relative to a parent is fixed in page
             * space, so its projection changes whenever any ancestor moves.
             * Without this, a node whose own animation has ended keeps a
             * stale transform while an ancestor is still animating.
             */
            node.isProjectionDirty = true
        }
    }

    /**
     * Propagate isSharedProjectionDirty and isTransformDirty
     * throughout the whole tree. A future revision can take another look at
     * this but for safety we still recalcualte shared nodes.
     */
    node.isSharedProjectionDirty ||= !!(
        node.isProjectionDirty ||
        parent.isProjectionDirty ||
        parent.isSharedProjectionDirty
    )

    node.isTransformDirty ||= parent.isTransformDirty
}

export function cleanDirtyNodes(node: IProjectionNode) {
    node.isProjectionDirty =
        node.isSharedProjectionDirty =
        node.isTransformDirty =
            false
}

function finishFrame(node: IProjectionNode) {
    cleanDirtyNodes(node)
    countLayer(node)
}

function clearSnapshot(node: IProjectionNode) {
    node.clearSnapshot()
}

function clearMeasurements(node: IProjectionNode) {
    node.clearMeasurements()
}

function forceLayoutMeasure(node: IProjectionNode) {
    node.isLayoutDirty = true
    node.updateLayout()
}

function clearIsLayoutDirty(node: IProjectionNode) {
    node.isLayoutDirty = false
}

/**
 * A dragged node doesn't layout animate, so it jumps to its new layout. Shift
 * its descendants' snapshots by the same amount, so they only animate layout
 * changes relative to it, rather than lagging behind.
 *
 * If its drag ended since the snapshot (e.g. drag disabled from onDrag), it
 * layout animates again, so its descendants mustn't follow its jump.
 */
function followDraggedAncestor(node: IProjectionNode) {
    const { snapshot, dragAncestor } = node
    const to = dragAncestor?.isAnimationBlocked && dragAncestor.layout
    if (!snapshot || !to || node.resumeFrom || node.isAnimationBlocked) return

    const from = dragAncestor!.dragSnapshot!
    eachAxis((axis) =>
        translateAxis(
            snapshot.layoutBox[axis],
            to.layoutBox[axis].min - from.layoutBox[axis].min
        )
    )
}

/**
 * Ready `node`, an ancestor of a node about to be measured: move its
 * accelerated transforms to the main thread, reset its transform when
 * layouts are measured, and read its scroll.
 */
function prepareAncestor(node: IProjectionNode) {
    node.shouldResetTransform = true
    demoteTransforms(node)

    /**
     * Percentage translates resolve against layoutBox dimensions,
     * so ancestors with them must be re-measured after transform reset.
     */
    if (
        typeof node.latestValues.x === "string" ||
        typeof node.latestValues.y === "string"
    ) {
        node.isLayoutDirty = true
    }

    node.updateScroll("snapshot")
}

/**
 * Measure a dragged node before the DOM changes, as willUpdate() would. Its
 * drag follows layout changes that its component doesn't have to render for
 * (e.g. it's memoized), by how far it moves from this snapshot. Its last
 * layout won't do: it can predate a scroll that its drag has already
 * followed, or include transforms of ancestors that this update resets.
 */
function snapshotDragged(node: IProjectionNode) {
    if (node.isAnimationBlocked && node.layout) {
        node.path.forEach(prepareAncestor)
        demoteTransforms(node)
        node.dragSnapshot = node.measure()
    }
}

/**
 * When a node is animation-blocked (e.g. during drag) and its component
 * didn't re-render (memoized), willUpdate() is never called so there's
 * no snapshot. Use the one startUpdate() took (or, if it took none or the
 * node was dragged since, its previous layout) and mark dirty so
 * resetTransform/updateLayout/notifyLayoutUpdate process it normally.
 */
function ensureDraggedNodesSnapshotted(node: IProjectionNode) {
    if (node.isAnimationBlocked && node.layout && !node.isLayoutDirty) {
        node.snapshot = node.dragSnapshot || node.layout
        node.isLayoutDirty = true
    }
}

/**
 * If a node's relative parent is about to be re-measured but the node isn't
 * (e.g. it's in another LayoutGroup), its relative target is out of date.
 * If it's layout animating, re-measure it too, so its relative target keeps
 * resolving against current layouts. Otherwise its layout is still valid
 * relative to its parent, so drop the relative target, and any targetDelta
 * left over from a finished animation while an ancestor still animates, to be
 * rebuilt from its layout.
 */
function syncRelativeLayout(node: IProjectionNode) {
    if (node.relativeTarget && node.relativeParent?.isLayoutDirty) {
        if (node.currentAnimation) {
            node.isLayoutDirty = true
        } else {
            node.targetDelta = undefined
            node.removeRelativeTarget()
        }
    }
}

function resetTransformStyle(node: IProjectionNode) {
    const { visualElement } = node.options
    if (visualElement?.getProps().onBeforeLayoutMeasure) {
        visualElement.notify("BeforeLayoutMeasure")
    }

    node.resetTransform()
}

function finishAnimation(node: IProjectionNode) {
    node.finishAnimation()
    node.targetDelta = node.relativeTarget = node.target = undefined
    node.isProjectionDirty = true
}

function resolveTargetDelta(node: IProjectionNode) {
    node.resolveTargetDelta()
}

function calcProjection(node: IProjectionNode) {
    node.calcProjection()
}

function resetSkewAndRotation(node: IProjectionNode) {
    node.resetSkewAndRotation()
}

const toEdges = ({ x, y }: Box) => [x.min, x.max, y.min, y.max]

function mixAxisDeltaLinear(output: AxisDelta, delta: AxisDelta, p: number) {
    output.translate = mixNumber(delta.translate, 0, p)
    output.scale = mixNumber(delta.scale, 1, p)
    output.origin = delta.origin
    output.originPoint = delta.originPoint
}

export function mixAxis(output: Axis, from: Axis, to: Axis, p: number) {
    output.min = mixNumber(from.min, to.min, p)
    output.max = mixNumber(from.max, to.max, p)
}

export function mixBox(output: Box, from: Box, to: Box, p: number) {
    mixAxis(output.x, from.x, to.x, p)
    mixAxis(output.y, from.y, to.y, p)
}

/**
 * Write a style the projection owns to a node's element, unless it's what
 * was last written (see `written`).
 */
function write(
    { written }: IProjectionNode,
    style: any, // CSSStyleDeclaration - doesn't allow numbers to be assigned to properties
    key: string,
    value: any
) {
    if (written[key] !== value) style[key] = written[key] = value
}

/**
 * Give a node's element a layer while it has a projection transform (see
 * layerBudget), and take it away after. An element with a will-change of
 * its own keeps that.
 */
function setLayer(
    node: IProjectionNode,
    style: any,
    styleProp?: MotionStyle,
    isLayer?: boolean
) {
    if (
        (isLayer || node.wroteLayer) &&
        !styleProp?.willChange &&
        !node.latestValues.willChange
    ) {
        node.wroteLayer = isLayer
        write(node, style, "willChange", isLayer ? "transform" : "")
    }
}

/**
 * Whether the projection can write over a key's style. While an element
 * projects, a frame that writes its projection writes these keys first,
 * as the projection might have written over them, and no other key.
 */
const isProjectionStyle = (key: string) =>
    transformProps.has(key) ||
    !!scaleCorrectors[key] ||
    /^(transform|origin|opacity|visibility|pointerEvents)/.test(key)

/**
 * The shared animations of the layout animations starting in this frame,
 * by the transition their nodes were given. Nodes given the same one, like
 * those of one animateLayout(), or none, like a component's, share one.
 * Its controls (pause, time, speed) are the clock's, so nodes given
 * different transitions don't share one.
 */
let clocks: Map<unknown, MultiValueRef> | undefined

function getLayoutClock(key: unknown) {
    if (!clocks) {
        clocks = new Map()
        /**
         * Start them once every node starting this frame has joined, which
         * they do in this step.
         */
        frame.update(startLayoutClocks, false, true)
    }
    let ref = clocks.get(key)
    ref || clocks.set(key, (ref = {}))
    return ref
}

function startLayoutClocks() {
    const started = clocks!
    clocks = undefined
    started.forEach((ref) => ref.animation?.start())
}

function hasOpacityCrossfade(node: IProjectionNode) {
    return node.animationValues?.opacityExit !== undefined
}

const defaultLayoutTransition = {
    duration: 0.45,
    ease: [0.4, 0, 0.1, 1],
}

/**
 * Align an axis to the start of another, keeping the length of a layout axis.
 * The length is read first, as output can be the layout axis itself.
 */
function alignAxis(output: Axis, from: Axis, layout: Axis) {
    output.max = calcLength(layout) + (output.min = from.min)
}

function shouldAnimatePositionOnly(
    animationType: string | undefined,
    snapshot: Box,
    layout: Box
) {
    return (
        animationType === "position" ||
        (animationType === "preserve-aspect" &&
            !isNear(aspectRatio(snapshot), aspectRatio(layout), 0.2))
    )
}

function checkNodeWasScrollRoot(node: IProjectionNode) {
    return node !== node.root && node.scroll?.wasRoot
}
