import { HTMLProjectionNode } from "motion-dom"
import {
    MeasureLayout,
    MeasureLayoutWithContext,
} from "./layout/MeasureLayout"
import { FeaturePackages } from "./types"

export const layout: FeaturePackages = {
    layout: {
        ProjectionNode: HTMLProjectionNode,
        MeasureLayout,
        lifecycle: MeasureLayoutWithContext.prototype,
    },
}
