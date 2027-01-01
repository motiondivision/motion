"use client"

import type { VisualElement } from "motion-dom"
import { noop, warnOnce } from "motion-utils"
import { useContext, useRef } from "react"
import { MotionContext, MotionContextProps } from "../../context/MotionContext"
import { useIsomorphicLayoutEffect } from "../../utils/use-isomorphic-effect"
import { MotionProps } from "../types"
import { getInitializedFeatureDefinitions } from "./definitions"
import { MeasureLayout } from "./layout/MeasureLayoutShell"
import { loadFeatures } from "./load-features"
import { FeatureLoader, FeatureLoaders } from "./types"

/**
 * The latest context of each mounted component that can fetch features.
 */
const mounted = new Set<{ current: MotionContextProps }>()

/**
 * If the feature that makes projection nodes has arrived, give a component
 * the node it would have made while rendering, had the feature been there.
 * Its ancestors are given theirs first, as a node finds its parent when
 * it's made.
 *
 * Nodes are mounted once each has been made, as they are when made while
 * rendering. A node made after another has mounted with its layoutId
 * would take over from it.
 */
function ensureNode(
    visualElement: VisualElement | undefined,
    made?: VisualElement[]
) {
    const { projection } = visualElement || {}

    /**
     * A node that only measures, which a draggable element has before the
     * layout feature arrives, is replaced by one that projects.
     */
    if (!visualElement || (projection && !projection.isMeasureOnly)) return

    const { layout, drag } = getInitializedFeatureDefinitions()
    const ProjectionNode = layout?.ProjectionNode || drag?.ProjectionNode
    if (!ProjectionNode) return

    /**
     * Every component above is given a node, as each would have made one
     * while rendering. That includes components that don't fetch features
     * themselves, like `m` components.
     */
    ensureNode(visualElement.parent, made)

    /**
     * `create` mounts the node of an element that's there. Without the
     * element it only makes the node, as it does while rendering.
     */
    const { current } = visualElement
    visualElement.current = made ? null : current
    ProjectionNode.create(
        visualElement,
        visualElement.props,
        visualElement.promotion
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
    visualElement.measurer?.attach()
}

/**
 * When a feature arrives, mounted components take it up without rendering
 * again. Each is given its projection node, and the visual elements whose
 * props use the feature mount it.
 */
const notify = (keys: FeatureLoader["keys"]) => {
    const definitions = getInitializedFeatureDefinitions()
    const made: VisualElement[] = []

    for (const { current } of mounted) ensureNode(current.visualElement, made)
    made.forEach(attachNode)

    for (const { current } of mounted) {
        const visualElement = current.visualElement!
        visualElement.current &&
            keys.some((key) =>
                definitions[key]?.isEnabled(visualElement.props)
            ) &&
            visualElement.updateFeatures()
    }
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
    const latest = useRef(context)
    const parent = useContext(MotionContext)

    /**
     * A change of variant labels makes a new context, which is given its
     * visual element later in this render.
     */
    context.visualElement ||= latest.current.visualElement
    latest.current = context

    /**
     * A component below this one that makes its projection node while it
     * renders gives this one its node first, if it rendered before the
     * feature arrived.
     */
    context.project ||= () => ensureNode(context.visualElement)

    /**
     * A layout effect, as the effect that mounts an element's features is
     * one too and runs after this. The drag feature needs the element's
     * node when it mounts. A feature that arrived between this component's
     * render and now missed it.
     */
    useIsomorphicLayoutEffect(() => {
        mounted.add(latest)
        ensureNode(latest.current.visualElement)
        return () => {
            mounted.delete(latest)
        }
    }, [])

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
     * its own. If it's mounted, it's given its node here rather than when
     * it makes its visual element, so the node is mounted too.
     */
    ensureNode(parent.visualElement)
    ensureNode(context.visualElement)

    return MeasureLayout
}

/**
 * Fetch every feature now, for instance before a test runs or ahead of an
 * interaction that needs one. Rejects if one fails to load, so catch it
 * where that's expected.
 */
export const preloadFeatures = (loaders: FeatureLoaders) =>
    Promise.all(Object.keys(loaders).map((name) => fetchFeature(loaders, name)))
