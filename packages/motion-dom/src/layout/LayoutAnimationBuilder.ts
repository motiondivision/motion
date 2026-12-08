import { activeScope } from "../scope/active"
import { GroupAnimation } from "../animation/GroupAnimation"
import { supportPlayback } from "../animation/playback"
import type { AnimationOptions, Transition } from "../animation/types"
import { frameData } from "../frameloop"
import { flushFrame } from "../frameloop/flush-frame"
import { microtask } from "../frameloop/microtask"
import { HTMLProjectionNode } from "../projection/node/HTMLProjectionNode"
import type { IProjectionNode } from "../projection/node/types"
import { visualElementStore } from "../render/store"
import { resolveVisualElement } from "./visual-element"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"
import { layoutProjection } from "../gestures/drag/projection"
import type { MultiValueRef } from "../animation/animate/multi-value"
import { defaultLayoutTransition } from "../projection/node/create-projection-node"
import {
    animateStyles,
    defaultLayoutStyles,
    readStyles,
    type StyleValues,
} from "./styles"

type LayoutAnimationScope = Element | Document
type LayoutBuilderResolve = (animation: GroupAnimation) => void
type LayoutBuilderReject = (error: unknown) => void

interface RestorePoint {
    parent: Element
    next: ChildNode | null
}

const layoutSelector = "[data-layout],[data-layout-id]"

/**
 * All imperatively-created projection nodes live in one persistent tree,
 * shared across animateLayout() calls (and with any React-created nodes,
 * via the singleton document root). Keyed by element for reuse.
 */
const layoutNodes = new WeakMap<Element, IProjectionNode>()

/**
 * Builders created within the same synchronous tick are flushed together
 * as a single "commit": every node is snapshotted before any updateDom
 * runs, mirroring React batching renders from different parts of the tree.
 */
let pendingBuilders: LayoutAnimationBuilder[] | undefined

function collectLayoutElements(scope: LayoutAnimationScope): HTMLElement[] {
    const elements: HTMLElement[] = []

    if (scope instanceof HTMLElement && scope.matches(layoutSelector)) {
        elements.push(scope)
    }

    scope.querySelectorAll(layoutSelector).forEach((element) => {
        if (element instanceof HTMLElement) elements.push(element)
    })

    return elements
}

function getProjectionParent(element: Element): IProjectionNode | undefined {
    let ancestor = element.parentElement
    while (ancestor) {
        const node = layoutNodes.get(ancestor)
        if (node?.instance) return node
        ancestor = ancestor.parentElement
    }
    return undefined
}

function readNodeOptions(element: HTMLElement, transition?: Transition) {
    const layoutAttr = element.getAttribute("data-layout")
    const layoutId = element.getAttribute("data-layout-id") ?? undefined

    return {
        layoutId,
        layout: layoutAttr !== null ? true : undefined,
        animationType: (!layoutAttr || layoutAttr === "true"
            ? "both"
            : layoutAttr) as "both",
        transition,
    }
}

function prepareNode(
    element: HTMLElement,
    transition?: Transition
): IProjectionNode {
    registerLayoutProjection()
    let node = layoutNodes.get(element)

    if (!node) {
        const visualElement = resolveVisualElement(element)

        node = new HTMLProjectionNode(
            visualElement.latestValues,
            getProjectionParent(element)
        )
        visualElement.projection = node

        node.setOptions({
            ...readNodeOptions(element, transition),
            visualElement,
        })
        node.mount(element)
        layoutNodes.set(element, node)
    } else {
        node.setOptions(readNodeOptions(element, transition))
    }

    node.isPresent = true
    if (node.options.onExitComplete) {
        node.setOptions({ onExitComplete: undefined })
    }

    return node
}

/**
 * Create a node for an element in the shared imperative tree. Returns the
 * node and a function that releases it.
 */
function createLayoutNode(
    element: HTMLElement
): [IProjectionNode, VoidFunction] {
    const node = prepareNode(element)

    return [
        node,
        () => layoutNodes.get(element) === node && dropNode(element, node),
    ]
}

/**
 * Let drag() create its nodes in the shared imperative tree, so drag
 * gestures and layout animations work together. Called when a layout
 * animation starts rather than at import, so this module has no side
 * effects. Nodes drag() made before then are upgraded, parents first, so
 * each finds its projection parent.
 */
export function registerLayoutProjection() {
    if (layoutProjection.create) return
    layoutProjection.create = createLayoutNode
    ;[...layoutProjection.pending]
        .sort((a, b) =>
            a.instance.compareDocumentPosition(b.instance) & 2 ? 1 : -1
        )
        .forEach((node) => node.upgrade(createLayoutNode(node.instance)))
}

/**
 * Get a projection node for an element, so motion/remix can measure and
 * animate its layout. Reuses a node owned by a `motion` component or
 * animateLayout(), otherwise creates one in the shared imperative tree.
 * Returns the node and a function that releases it.
 */
export function acquireProjectionNode(
    element: HTMLElement
): [IProjectionNode, VoidFunction] {
    registerLayoutProjection()
    const owned =
        layoutNodes.get(element) || visualElementStore.get(element)?.projection

    /**
     * A VisualElement can outlive a node we released (e.g. a stopped
     * drag()), so only reuse a node that's still mounted.
     */
    return owned?.instance ? [owned, () => {}] : createLayoutNode(element)
}

/**
 * A single builder collects its elements in document order already. Only
 * sort when several builders were merged: comparing two siblings walks
 * their sibling list, so sorting a long flat list takes quadratic time.
 */
function sortDocumentOrder(elements: Iterable<HTMLElement>, sort: boolean) {
    const sorted = [...elements]
    return sort
        ? sorted.sort((a, b) =>
              a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
                  ? -1
                  : 1
          )
        : sorted
}

function dropNode(element: Element, node: IProjectionNode) {
    node.setOptions({ onExitComplete: undefined })

    /**
     * Stop any lingering animation so it can't leak into future updates.
     * A follow node can share its currentAnimation with a surviving lead
     * (via resumingFrom), in which case it isn't ours to stop.
     */
    const stack = node.getStack()
    if (!stack || node.isLead()) node.currentAnimation?.stop()

    node.unmount()
    layoutNodes.delete(element)
}

function flushPendingBuilders() {
    const builders = pendingBuilders
    if (!builders) return
    pendingBuilders = undefined

    /**
     * A previous animation may have been seeked while paused
     * (controls.time = x) without a frame having rendered it. Materialise
     * that state into the DOM before taking snapshots.
     */
    frameData.isProcessing || flushFrame()

    /**
     * Discover and mount every node across all builders before snapshotting
     * any of them. Mounting during an active update flags isLayoutDirty,
     * which would make that node's own willUpdate skip its snapshot.
     * Document order guarantees ancestors mount before descendants, even
     * when they're discovered by different builders.
     */
    const targets = new Map<HTMLElement, LayoutAnimationBuilder[]>()
    for (const builder of builders) {
        for (const element of builder.collectTargets()) {
            const owners = targets.get(element)
            owners ? owners.push(builder) : targets.set(element, [builder])
        }
    }

    const union = new Map<HTMLElement, IProjectionNode>()
    for (const element of sortDocumentOrder(
        targets.keys(),
        builders.length > 1
    )) {
        const owners = targets.get(element)!
        const node = prepareNode(
            element,
            owners[owners.length - 1].transitionFor(element)
        )
        for (const owner of owners) owner.adopt(element, node)
        union.set(element, node)
    }

    for (const builder of builders) builder.readStyles()

    union.forEach((node) => {
        node.isLayoutDirty = false
        node.willUpdate()
    })

    const updatePromises: Promise<void>[] = []
    for (const builder of builders) {
        const result = builder.runUpdate()
        if (result) updatePromises.push(result)
    }

    const commit = () => {
        /**
         * Process all additions before any removals so that, even across
         * builders, a removed member knows whether a replacement with the
         * same layoutId was added in this commit.
         */
        const newMemberIds = new Set<string>()
        for (const builder of builders) {
            builder.reconcileAdditions(newMemberIds)
        }
        for (const builder of builders) {
            builder.reconcileRemovals(newMemberIds)
        }

        let root: IProjectionNode | undefined
        union.forEach((node) => (root ||= node.root))
        for (const builder of builders) root ||= builder.getRoot()

        root?.didUpdate()

        /**
         * The root flushes the update on a microtask, synchronously
         * processing the frame that creates the layout animations. Collect
         * them in a later microtask step of the same pass.
         */
        microtask.render(() => {
            for (const builder of builders) builder.finalize()
        })
    }

    updatePromises.length ? Promise.all(updatePromises).then(commit) : commit()
}

/**
 * Snapshot every pending animateLayout() now, rather than on the next
 * microtask. For renderers that tell us a DOM update is about to happen
 * and then make it synchronously (e.g. a beforeUpdate/commit pair), with
 * updateDom returning a promise that resolves on commit.
 */
export const flushLayoutSnapshots = flushPendingBuilders

export class LayoutAnimationBuilder {
    private sharedTransitions = new Map<string, LayoutAnimationOptions>()

    private notifyReady: LayoutBuilderResolve = () => {}
    private rejectReady: LayoutBuilderReject = () => {}
    private readyPromise: Promise<GroupAnimation>

    private tracked = new Map<HTMLElement, IProjectionNode>()
    private restorePoints = new Map<HTMLElement, RestorePoint>()
    private styleOrigins = new Map<HTMLElement, StyleValues>()
    private updateError: unknown

    constructor(
        private scope: LayoutAnimationScope,
        private updateDom: () => void | Promise<void>,
        private defaultOptions?: LayoutAnimationOptions
    ) {
        registerLayoutProjection()
        supportPlayback()
        this.readyPromise = new Promise<GroupAnimation>((resolve, reject) => {
            this.notifyReady = resolve
            this.rejectReady = reject
        })

        if (!pendingBuilders) {
            pendingBuilders = []
            queueMicrotask(flushPendingBuilders)
        }
        pendingBuilders.push(this)
    }

    shared(id: string, transition: LayoutAnimationOptions): this {
        this.sharedTransitions.set(id, transition)
        return this
    }

    then(resolve: LayoutBuilderResolve, reject?: LayoutBuilderReject) {
        return this.readyPromise.then(resolve, reject)
    }

    transitionFor(element: HTMLElement): Transition | undefined {
        const layoutId = element.getAttribute("data-layout-id")
        return ((layoutId && this.sharedTransitions.get(layoutId)) ||
            this.defaultOptions) as Transition | undefined
    }

    adopt(element: HTMLElement, node: IProjectionNode) {
        this.tracked.set(element, node)
        this.restorePoints.set(element, {
            parent: element.parentElement!,
            next: element.nextSibling,
        })
    }

    /**
     * Read the styles each element animates, before updateDom changes them.
     */
    readStyles() {
        this.tracked.forEach((_, element) => {
            const keys =
                (this.transitionFor(element) as LayoutAnimationOptions)
                    ?.styles ?? defaultLayoutStyles
            keys && this.styleOrigins.set(element, readStyles(element, keys))
        })
    }

    collectTargets() {
        return collectLayoutElements(this.scope)
    }

    runUpdate(): Promise<void> | undefined {
        try {
            const result = this.updateDom()
            if (result && typeof result.then === "function") {
                return result.then(undefined, (error: unknown) => {
                    this.updateError = error
                })
            }
        } catch (error) {
            this.updateError = error
        }
        return undefined
    }

    reconcileAdditions(newMemberIds: Set<string>) {
        for (const element of collectLayoutElements(this.scope)) {
            if (this.tracked.has(element)) continue
            const node = prepareNode(element, this.transitionFor(element))
            this.adopt(element, node)
            node.options.layoutId && newMemberIds.add(node.options.layoutId)
        }
    }

    reconcileRemovals(newMemberIds: Set<string>) {
        this.tracked.forEach((node, element) => {
            if (element.isConnected) return

            const restore = this.restorePoints.get(element)
            this.restorePoints.delete(element)

            const { layoutId } = node.options
            const stack = node.getStack()
            const hasSurvivor =
                stack &&
                stack.members.some(
                    (member) =>
                        member !== node &&
                        (member.instance as HTMLElement | undefined)
                            ?.isConnected
                )

            /**
             * A removed lead with a surviving stack member - and no
             * replacement member added this commit - runs an exit
             * crossfade: restore the element to its old position in the
             * DOM, relegate it and let the survivor take over. It's
             * removed again once the animation completes.
             */
            if (
                layoutId &&
                node.isLead() &&
                hasSurvivor &&
                !newMemberIds.has(layoutId)
            ) {
                if (restore && restore.parent.isConnected) {
                    restore.parent.insertBefore(
                        element,
                        restore.next?.parentNode === restore.parent
                            ? restore.next
                            : null
                    )
                    node.isPresent = false
                    node.setOptions({
                        onExitComplete: () => {
                            element.remove()
                            dropNode(element, node)
                        },
                    })
                    if (node.relegate()) return

                    element.remove()
                }
            }

            dropNode(element, node)
            this.tracked.delete(element)
        })
    }

    getRoot(): IProjectionNode | undefined {
        let root: IProjectionNode | undefined
        this.tracked.forEach((node) => (root ||= node.root))
        return root
    }

    finalize() {
        if (this.updateError) {
            this.rejectReady(this.updateError)
            return
        }

        const animations: GroupAnimation["animations"] = []
        this.tracked.forEach((node) => {
            if (node.instance && node.currentAnimation) {
                animations.push(node.currentAnimation)
            }
        })

        /**
         * Styles updateDom changed animate on one clock of their own, with
         * the transition of their element's layout animation.
         */
        const ref: MultiValueRef = {}
        this.styleOrigins.forEach((from, element) => {
            const node = this.tracked.get(element)
            node?.instance &&
                animateStyles(
                    element,
                    node.options.visualElement!,
                    from,
                    this.transitionFor(element) || defaultLayoutTransition,
                    ref,
                    animations
                )
        })
        ref.animation?.start()

        this.notifyReady(new GroupAnimation(animations))
    }
}

/**
 * Options for animateLayout(): the transition of its layout animations,
 * and `styles`, the styles that animate from their values before
 * updateDom to those after. `false` animates none.
 */
export type LayoutAnimationOptions = AnimationOptions & {
    styles?: string[] | false
}

export function parseAnimateLayoutArgs(
    scopeOrUpdateDom: ElementOrSelector | (() => void),
    updateDomOrOptions?: (() => void) | LayoutAnimationOptions,
    options?: LayoutAnimationOptions
): {
    scope: Element | Document
    updateDom: () => void
    defaultOptions?: LayoutAnimationOptions
} {
    if (typeof scopeOrUpdateDom === "function") {
        return {
            scope: activeScope.current?.root || document,
            updateDom: scopeOrUpdateDom,
            defaultOptions: updateDomOrOptions as
                | LayoutAnimationOptions
                | undefined,
        }
    }

    const scope =
        scopeOrUpdateDom instanceof Document
            ? scopeOrUpdateDom
            : resolveElements(scopeOrUpdateDom)[0] ?? document

    return {
        scope,
        updateDom: updateDomOrOptions as () => void,
        defaultOptions: options,
    }
}
