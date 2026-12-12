import type { FeatureBundle } from "./definitions"

/**
 * Fetches the drag (`"drag"`) or layout (`"layout"`) features and passes
 * them to `done`. The CommonJS build swaps this file for load.sync.ts.
 */
export const loadFeatures = (
    key: string,
    done: (features: FeatureBundle) => void
) => {
    ;(key === "drag"
        ? import("./drag-measure").then((m) => m.dragFeatures)
        : import("./layout-fetched").then((m) => m.layoutFeatures)
    ).then(done)
}
