import { HTMLProjectionNode } from "motion-dom"
import { MeasureLayoutWithContext } from "./layout/MeasureLayout"
import { FeaturePackages } from "./types"

/**
 * The layout feature as a component fetches it. The component has had its
 * MeasureLayoutShell from the first render, so this brings the projection
 * node and the methods the shell runs.
 */
export const layout: FeaturePackages = {
    layout: {
        ProjectionNode: HTMLProjectionNode,
        lifecycle: MeasureLayoutWithContext.prototype,
    },
}
