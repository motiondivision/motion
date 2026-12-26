"use client"

import { dragMeasure } from "../../motion/features/drag-measure"
import { FeatureBundle } from "../../motion/features/types"
import { domAnimation } from "./features-animation"

/**
 * Animations, gestures, pan and drag — without the layout projection
 * system. Use `domMax` when combining `drag` with `layout`, `layoutId`,
 * `layoutScroll`, or `Reorder`.
 *
 * @public
 */
export const domDrag: FeatureBundle = /* @__PURE__ */ Object.assign(
    {},
    domAnimation,
    dragMeasure
)
