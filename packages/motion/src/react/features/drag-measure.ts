import { DragGesture } from "../gestures/drag"
import { PanGesture } from "../gestures/pan"
import { anyProp, FeatureBundle } from "./definitions"

/**
 * Pan and drag. `motion` from motion/react fetches this file the first time
 * a component's props need it (built as motion/features/drag-measure.mjs).
 */
export const pan = {
    isEnabled: /* @__PURE__ */ anyProp(
        "onPan onPanStart onPanSessionStart onPanEnd"
    ),
    Feature: PanGesture,
}

export const drag = {
    isEnabled: /* @__PURE__ */ anyProp("drag dragControls _dragX _dragY"),
    Feature: DragGesture,
}

export const dragFeatures: FeatureBundle = { pan, drag }
