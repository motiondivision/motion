import { anyProp, FeatureBundle } from "./definitions"
import { loadFeatures } from "./load.async"

/**
 * The features fetched on demand for `motion` components of motion/react,
 * shared by all of them. `m` components never see them.
 */
export const registry: FeatureBundle = {}

/**
 * The props that make a component fetch each file.
 */
const triggers: Record<string, (props: any) => boolean> = {
    drag: /* @__PURE__ */ anyProp(
        "drag dragControls _dragX _dragY onPan onPanStart onPanSessionStart onPanEnd"
    ),
    layout: /* @__PURE__ */ anyProp("layout layoutId layoutScroll layoutRoot"),
}

const requests: Record<string, Promise<void>> = {}

/**
 * Loads the drag or layout features (once) into the registry.
 */
const request = (key: string) =>
    (requests[key] ||= new Promise<void>((resolve) =>
        loadFeatures(key, (features) => {
            Object.assign(registry, features)
            resolve()
        })
    ))

const waiting: Record<string, Set<VoidFunction>> = {}

/**
 * Loads the features `props` need that aren't loaded yet, and calls
 * `onLoad` (once, however often it is requested) when they arrive.
 */
export const requestFeatures = (props: any, onLoad: VoidFunction) => {
    for (const key in triggers) {
        if (!registry[key] && triggers[key](props)) {
            const callbacks = (waiting[key] ||= new Set())
            callbacks.size ||
                request(key).then(() => callbacks.forEach((load) => load()))
            callbacks.add(onLoad)
        }
    }
}

/**
 * The on-demand features, as motion components of motion/react take them
 * (m components don't, and so don't include this module).
 */
export interface OnDemandFeatures {
    registry_: FeatureBundle
    request_: (props: any, onLoad: VoidFunction) => void
}

export const onDemandFeatures: OnDemandFeatures = {
    registry_: registry,
    request_: requestFeatures,
}

/**
 * Loads every on-demand feature. Resolves when they are available.
 */
export const preloadFeatures = (): Promise<void> =>
    Promise.all([request("drag"), request("layout")]).then(() => {})
