"use client"

import type { VisualElement } from "motion-dom"
import { noop, warnOnce } from "motion-utils"
import { useContext } from "react"
import { MotionContext, MotionContextProps } from "../../context/MotionContext"
import { SwitchLayoutGroupContext } from "../../context/SwitchLayoutGroupContext"
import { useConstant } from "../../utils/use-constant"
import { useIsomorphicLayoutEffect } from "../../utils/use-isomorphic-effect"
import { MotionProps } from "../types"
import { getInitializedFeatureDefinitions } from "./definitions"
import { MeasureLayout, measurers } from "./layout/MeasureLayoutShell"
import { loadFeatures } from "./load-features"
import { FeatureLoader, FeatureLoaders } from "./types"

interface Entry {
    context?: MotionContextProps
    promotion?: any
    mount: () => VoidFunction
}

/**
 * Each component that can fetch features, by its visual element, and those
 * that are mounted.
 */
const entries = new WeakMap<VisualElement, Entry>()
const mounted = new Set<Entry>()

/**
 * Give a component the projection node it would have made while rendering,
 * had the feature been there. Its ancestors are given theirs first, as a
 * node finds its parent when it's made.
 *
 * Nodes are mounted once each has been made, as they are when made while
 * rendering. A node made after another has mounted with its layoutId
 * would take over from it.
 */
function ensureNode(
    visualElement: VisualElement | undefined,
    ProjectionNode: any,
    made?: VisualElement[]
) {
    const { projection } = visualElement || {}

    /**
     * A node that only measures, which a draggable element has before the
     * layout feature arrives, is replaced by one that projects.
     */
    if (!visualElement || (projection && !projection.isMeasureOnly)) return

    /**
     * Every component above is given a node, as each would have made one
     * while rendering. That includes components that don't fetch features
     * themselves, like `m` components.
     */
    ensureNode(visualElement.parent, ProjectionNode, made)

    /**
     * `create` mounts the node of an element that's there. Without the
     * element it only makes the node, as it does while rendering.
     */
    const { current } = visualElement
    visualElement.current = made ? null : current
    ProjectionNode.create(
        visualElement,
        visualElement.props,
        entries.get(visualElement)?.promotion
    )
    visualElement.current = current

    if (visualElement.projection !== projection) {
        made ? made.push(visualElement) : attachNode(visualElement)
    }
}

/**
 * Mount a node made for a mounted component, and set it up as the
 * component's MeasureLayout would have when it mounted.
 */
const attachNode = (visualElement: VisualElement) => {
    visualElement.current &&
        visualElement.projection!.mount(visualElement.current)
    measurers.get(visualElement)?.attach()
}

/**
 * Give a component its node if the feature that makes them has arrived.
 */
const project = (entry: Entry, made?: VisualElement[]) => {
    const { visualElement } = entry.context!
    const { layout, drag } = getInitializedFeatureDefinitions()
    const ProjectionNode = layout?.ProjectionNode || drag?.ProjectionNode

    visualElement && entries.set(visualElement, entry)
    ProjectionNode && ensureNode(visualElement, ProjectionNode, made)
}

/**
 * When a feature arrives, mounted components take it up without rendering
 * again. Each is given its projection node, and the visual elements whose
 * props use the feature mount it.
 */
const notify = (keys: FeatureLoader["keys"]) => {
    const definitions = getInitializedFeatureDefinitions()
    const made: VisualElement[] = []

    for (const entry of mounted) project(entry, made)
    made.forEach(attachNode)

    for (const { context } of mounted) {
        const visualElement = context!.visualElement!
        visualElement.current &&
            keys.some((key) =>
                definitions[key]?.isEnabled(visualElement.props)
            ) &&
            visualElement.updateFeatures()
    }
}

const createEntry = () => {
    const entry: Entry = {
        mount: () => {
            mounted.add(entry)

            /**
             * A feature that arrived between this component's render and
             * now missed it.
             */
            project(entry)

            return () => mounted.delete(entry)
        },
    }

    return entry
}

/**
 * How long to leave a feature that failed to load before a render asks
 * for it again.
 */
const retryDelay = 5000

const fetchFeature = (loaders: FeatureLoaders, name: string) => {
    const loader = loaders[name]

    if (loader.promise) return loader.promise

    const stopLoading = loader.whileLoading?.()

    loader.promise = loader.load().then(
        (features) => {
            loadFeatures(features)
            loader.isLoaded = true
        },
        (error) => {
            /**
             * A later render asks again, as a failed request can succeed
             * once the network is back. Browsers that keep a failed
             * module, like Chrome, only fetch it again after a reload.
             */
            loader.promise = undefined
            loader.failedAt = Date.now()
            warnOnce(
                false,
                `${name} failed to load. A page reload may be needed: ${error}`
            )
            throw error
        }
    )

    /**
     * Mounted components take the feature up before anything that waits
     * for it carries on. This is its own chain, so an error thrown here
     * is reported and not taken for a failed load.
     */
    loader.promise.then(() => notify(loader.keys), noop).finally(stopLoading)

    return loader.promise
}

/**
 * Fetch the features a component's props ask for. Each loader is shared by
 * every component, so a feature is only fetched once.
 *
 * The fetch starts during render, not in an effect, so a server-rendered
 * page asks for its features while it hydrates rather than afterwards.
 *
 * Returns the component that measures the layout of these components. It
 * differs from the layout feature's own, as it mounts before the feature
 * arrives.
 */
export function useAsyncFeatures(
    props: MotionProps,
    context: MotionContextProps,
    loaders: FeatureLoaders
) {
    const entry = useConstant(createEntry)
    const parent = useContext(MotionContext)
    entry.promotion = useContext(SwitchLayoutGroupContext)

    /**
     * A change of variant labels makes a new context, which is given its
     * visual element later in this render.
     */
    context.visualElement ||= entry.context?.visualElement
    entry.context = context

    /**
     * A component below this one that makes its projection node while it
     * renders gives this one its node first, if it rendered before the
     * feature arrived.
     */
    context.project ||= () => project(entry)

    /**
     * A layout effect, as the effect that mounts an element's features is
     * one too and runs after this. The drag feature needs the element's
     * node when it mounts.
     */
    useIsomorphicLayoutEffect(entry.mount, [])

    const definitions = getInitializedFeatureDefinitions()

    for (const name in loaders) {
        const loader = loaders[name]
        const definition = definitions[loader.keys[0]] as any

        /**
         * The feature can also arrive from elsewhere, like a component
         * that bundles it, or a loadFeatures() call. Components that
         * rendered before it did are told once this render is done.
         */
        if (definition.Feature || definition.ProjectionNode) {
            if (!loader.isLoaded) {
                loader.isLoaded = true
                queueMicrotask(() => notify(loader.keys))
            }
            continue
        }

        if (
            loader.promise ||
            loader.failedAt! > Date.now() - retryDelay ||
            !loader.keys.some((key) => definitions[key]?.isEnabled(props))
        ) {
            continue
        }

        fetchFeature(loaders, name).catch(noop)
    }

    /**
     * The components above this one are given their nodes before it makes
     * its own. A parent that fetches features is asked, as it knows more
     * about its node. Others, like `m` components, are reached through
     * their visual elements.
     */
    const ProjectionNode =
        definitions.layout?.ProjectionNode || definitions.drag?.ProjectionNode
    parent.project
        ? parent.project()
        : ProjectionNode && ensureNode(parent.visualElement, ProjectionNode)

    /**
     * A mounted component is given its node here rather than when it
     * makes its visual element, so the node is mounted too.
     */
    project(entry)

    return MeasureLayout
}

/**
 * Fetch every feature now, for instance before a test runs or ahead of an
 * interaction that needs one. Rejects if one fails to load, so catch it
 * where that's expected.
 */
export const preloadFeatures = (loaders: FeatureLoaders) =>
    Promise.all(Object.keys(loaders).map((name) => fetchFeature(loaders, name)))
