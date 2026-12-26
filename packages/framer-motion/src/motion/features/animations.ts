import { AnimationFeature } from "./animation"
import { ExitAnimationFeature } from "./animation/exit"
import { FeaturePackages } from "./types"

export const animations: FeaturePackages = {
    animation: {
        Feature: AnimationFeature,
        /**
         * A split point, so only apps with scroll-linked transforms
         * download what plays them on a timeline.
         */
        loadTransformBinder: () =>
            import("./animation/transform-binder").then(
                (m) => m.bindAccelerateTransform
            ),
    },
    exit: {
        Feature: ExitAnimationFeature,
    },
}
