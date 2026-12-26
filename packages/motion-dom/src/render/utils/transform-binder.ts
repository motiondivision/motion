import type { BindAccelerated } from "../../value"
import { featureDefinitions } from "../feature-definitions"

let binder: BindAccelerated | undefined
let loading: Promise<unknown> | undefined

/**
 * The binder that plays a transform on a timeline, like a `y` from
 * useScroll. Most apps never need it, so the animation feature fetches
 * it the first time one does. Until it arrives, there's none, and
 * `onLoad` is called once there is.
 */
export function getTransformBinder(onLoad: VoidFunction) {
    if (binder) return binder
    const load = featureDefinitions.animation?.loadTransformBinder
    if (!load) return
    loading ||= load().then((loaded) => (binder = loaded))
    loading.then(onLoad, () => {})
}
