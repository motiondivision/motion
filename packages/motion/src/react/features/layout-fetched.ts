import { anyProp, FeatureBundle, noFeature } from "./definitions"

/**
 * Layout animations. `motion` from motion/react fetches this file the
 * first time a component's props need it (built as
 * motion/features/layout-fetched.mjs).
 */
export const layout = {
    isEnabled: /* @__PURE__ */ anyProp(
        "layout layoutId layoutScroll layoutRoot"
    ),
    Feature: noFeature,
}

export const layoutFeatures: FeatureBundle = { layout }
