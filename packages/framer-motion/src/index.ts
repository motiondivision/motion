/**
 * Components
 */
export type * from "./animation/types"
export { AnimatePresence } from "./components/AnimatePresence"
export { PopChild } from "./components/AnimatePresence/PopChild"
export { PresenceChild } from "./components/AnimatePresence/PresenceChild"
export { LayoutGroup } from "./components/LayoutGroup"
export { LazyMotion } from "./components/LazyMotion"
export { MotionConfig } from "./components/MotionConfig"
export { Reorder } from "./components/Reorder"
export { SplitText } from "./components/SplitText"
export type { SplitTextProps } from "./components/SplitText"
export { useSplitText } from "./components/SplitText/use-split-text"
export * from "./dom"
export { m } from "./render/components/m/proxy"
export { motion } from "./render/components/motion/proxy"
export type {
    ResolvedValues,
    ScrapeMotionValuesFromProps,
} from "./render/types"

export { animations } from "./motion/features/animations"
export { makeUseVisualState } from "./motion/utils/use-visual-state"
export type { VisualState } from "./motion/utils/use-visual-state"
export { calcLength, createBox } from "motion-dom"
export { filterProps } from "./render/dom/utils/filter-props"
export type { AnimationType } from "./render/utils/types"
export { isBrowser } from "./utils/is-browser"
export { useComposedRefs } from "./utils/use-composed-ref"
export { useForceUpdate } from "./utils/use-force-update"
export { useIsomorphicLayoutEffect } from "./utils/use-isomorphic-effect"
export { useUnmountEffect } from "./utils/use-unmount-effect"

/**
 * Features
 */
export { domAnimation } from "./render/dom/features-animation"
export { domDrag } from "./render/dom/features-drag"
export { domLayout } from "./render/dom/features-layout"
export { domMax } from "./render/dom/features-max"
export { domMin } from "./render/dom/features-min"
export { pinchFeatures } from "./render/dom/features-pinch"

/**
 * Motion values
 */
export { useMotionValueEvent } from "./utils/use-motion-value-event"
export { useElementScroll } from "./value/scroll/use-element-scroll"
export { useViewportScroll } from "./value/scroll/use-viewport-scroll"
export { useMotionTemplate } from "./value/use-motion-template"
export { useMotionValue } from "./value/use-motion-value"
export { useScroll } from "./value/use-scroll"
export type { UseScrollOptions } from "./value/use-scroll"
export { useFollowValue } from "./value/use-follow-value"
export type { FollowValueOptions } from "motion-dom"
export { useSpring } from "./value/use-spring"
export { useTime } from "./value/use-time"
export { useTransform } from "./value/use-transform"
export { useVelocity } from "./value/use-velocity"
export { useWillChange } from "./value/use-will-change"
export { WillChangeMotionValue } from "./value/use-will-change/WillChangeMotionValue"
export { resolveMotionValue } from "motion-dom"

/**
 * Accessibility
 */
export { useReducedMotion } from "./utils/reduced-motion/use-reduced-motion"
export { useReducedMotionConfig } from "./utils/reduced-motion/use-reduced-motion-config"

/**
 * Utils
 */
export { MotionGlobalConfig } from "motion-utils"
export { animationControls } from "./animation/hooks/animation-controls"
export { useAnimate } from "./animation/hooks/use-animate"
export { useScopeMotion } from "./animation/hooks/use-scope-motion"
export type { UseScopeMotionOptions } from "./animation/hooks/use-scope-motion"
export { useAnimateMini } from "./animation/hooks/use-animate-style"
export {
    useAnimation,
    useAnimationControls,
} from "./animation/hooks/use-animation"
export { animateVisualElement } from "motion-dom"
export {
    useIsPresent,
    usePresence,
} from "./components/AnimatePresence/use-presence"
export { usePresenceData } from "./components/AnimatePresence/use-presence-data"
export { useDomEvent } from "./events/use-dom-event"
export {
    DragControls,
    useDragControls,
} from "./gestures/drag/use-drag-controls"
export { isMotionComponent } from "./motion/utils/is-motion-component"
export { unwrapMotionComponent } from "./motion/utils/unwrap-motion-component"
export { isValidMotionProp } from "./motion/utils/valid-prop"
export { addScaleCorrector } from "motion-dom"
export { useInstantLayoutTransition } from "./projection/use-instant-layout-transition"
export { useResetProjection } from "./projection/use-reset-projection"
export { buildTransform, visualElementStore, VisualElement } from "motion-dom"
export { useAnimationFrame } from "./utils/use-animation-frame"
export { useCycle } from "./utils/use-cycle"
export type { Cycle, CycleState } from "./utils/use-cycle"
export { useInView } from "./utils/use-in-view"
export type { UseInViewOptions } from "./utils/use-in-view"
export {
    disableInstantTransitions,
    useInstantTransition,
} from "./utils/use-instant-transition"
export { usePageInView } from "./utils/use-page-in-view"
export { transformViewBoxPoint } from "./utils/transform-viewbox-point"
export { correctParentTransform } from "./utils/transform-rotated-parent"

/**
 * Appear animations
 */
export { optimizedAppearDataAttribute } from "motion-dom"
export { startOptimizedAppearAnimation } from "./animation/optimized-appear/start"

/**
 * Contexts
 */
export { LayoutGroupContext } from "./context/LayoutGroupContext"
export { MotionConfigContext } from "./context/MotionConfigContext"
export { MotionContext } from "./context/MotionContext"
export { PresenceContext } from "./components/AnimatePresence/context"
export { SwitchLayoutGroupContext } from "./context/SwitchLayoutGroupContext"

/**
 * Types
 */
export type { AnimatePresenceProps } from "./components/AnimatePresence/types"
export type { LazyProps } from "./components/LazyMotion/types"
export type { MotionConfigProps } from "./components/MotionConfig"
export type {
    HydratedFeatureDefinition,
    HydratedFeatureDefinitions,
    FeatureDefinition,
    FeatureDefinitions,
    FeaturePackage,
    FeaturePackages,
    FeatureBundle,
    LazyFeatureBundle,
} from "./motion/features/types"
export type {
    MotionProps,
    MotionStyle,
    MotionTransform,
    VariantLabels,
} from "./motion/types"
export { arc } from "motion-dom"
export type { ArcOptions, IProjectionNode, MotionPath } from "motion-dom"
export type { DOMMotionComponents } from "./render/dom/types"
export type { ForwardRefComponent, HTMLMotionProps } from "./render/html/types"
export type {
    SVGAttributesAsMotionValues,
    SVGMotionProps,
} from "./render/svg/types"
export type { CreateVisualElement } from "./render/types"
export type { FlatTree } from "motion-dom"
export type { ScrollMotionValues } from "./value/scroll/utils"

/**
 * Deprecated
 */
export { useAnimatedState as useDeprecatedAnimatedState } from "./animation/hooks/use-animated-state"
export { AnimateSharedLayout } from "./components/AnimateSharedLayout"
export { DeprecatedLayoutGroupContext } from "./context/DeprecatedLayoutGroupContext"
export { useInvertedScale as useDeprecatedInvertedScale } from "./value/use-inverted-scale"

// Keep explicit delay in milliseconds export for BC with Framer
export { delay, type DelayedFunction } from "motion-dom"
