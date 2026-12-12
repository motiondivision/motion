import { HTMLVisualElement } from "../../render/HTMLVisualElement"
import { SVGVisualElement } from "../../render/SVGVisualElement"
import type {
    VisualElement,
    VisualElementOptions,
} from "../../render/VisualElement"
import { MotionFeatureDefinition, noFeature } from "./definitions"

/**
 * Makes the visual elements of motion components (HTML or SVG). Part of
 * every bundle but `pinchFeatures`, so `m` components without features
 * carry no engine. Never enabled as a feature itself.
 */
export const renderer: MotionFeatureDefinition = {
    isEnabled: () => false,
    Feature: noFeature,
    create_: (isSVG: boolean, options: VisualElementOptions): VisualElement =>
        new ((isSVG
            ? SVGVisualElement
            : HTMLVisualElement) as typeof VisualElement)(options),
}
