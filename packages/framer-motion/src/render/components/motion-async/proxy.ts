import { AnimationFeature } from "../../../motion/features/animation"
import { gestureAnimations } from "../../../motion/features/gestures"
import { MeasureLayout } from "../../../motion/features/layout/MeasureLayoutShell"
import {
    preloadFeatures as preload,
    useAsyncFeatures,
} from "../../../motion/features/use-async-features"
import { MotionContextProps } from "../../../context/MotionContext"
import { MotionProps } from "../../../motion/types"
import { createDomVisualElement } from "../../dom/create-visual-element"
import { createMotionProxy } from "../create-proxy"
import { featureLoaders } from "./loaders"

/**
 * A motion component with animations and gestures, that fetches layout
 * and drag code the first time a component's props need it.
 *
 * The feature that runs `exit` animations isn't here. It loads with
 * AnimatePresence, the only place an exit runs.
 *
 * The React side of layout animations is here from the start, as the
 * component useAsyncFeatures returns. It does nothing until the projection
 * code arrives, and then needs no render to take part in the next layout
 * change.
 *
 * Features are shared by every component on the page, so `m` components
 * are given it too. The code these components fetch has a projection node
 * for them, and nothing else that would drive it.
 */
export const motion = /*@__PURE__*/ createMotionProxy(
    /*@__PURE__*/ Object.assign(
        { animation: { Feature: AnimationFeature }, layout: { MeasureLayout } },
        gestureAnimations
    ),
    createDomVisualElement,
    (props: MotionProps, context: MotionContextProps) =>
        useAsyncFeatures(props, context, featureLoaders)
)

/**
 * Fetch the layout and drag features now, rather than when a component
 * first needs them. Await it in a test's setup, or call it ahead of an
 * interaction, so the first layout change or drag isn't missed.
 */
export const preloadFeatures = () => preload(featureLoaders)
