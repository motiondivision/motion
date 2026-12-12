import type { FeatureBundle } from "./definitions"
import { layout } from "../layout/feature"

/**
 * Layout animations. `motion` from motion/react fetches this file the
 * first time a component's props need it (built as
 * motion/features/layout-fetched.mjs).
 */
export { layout }

export const layoutFeatures: FeatureBundle = { layout }
