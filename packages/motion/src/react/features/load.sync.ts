import type { FeatureBundle } from "./definitions"
import { dragFeatures } from "./drag-measure"
import { layoutFeatures } from "./layout-fetched"

/**
 * load.async.ts without fetching: passes the drag (`"drag"`) or layout
 * (`"layout"`) features to `done` at once.
 */
export const loadFeatures = (
    key: string,
    done: (features: FeatureBundle) => void
) => done(key === "drag" ? dragFeatures : layoutFeatures)
