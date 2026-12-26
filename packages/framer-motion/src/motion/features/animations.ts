import { bindAccelerateTransform } from "motion-dom"
import { AnimationFeature } from "./animation"
import { ExitAnimationFeature } from "./animation/exit"
import { FeaturePackages } from "./types"

export const animations: FeaturePackages = {
    animation: {
        Feature: AnimationFeature,
        bindTransform: bindAccelerateTransform,
    },
    exit: {
        Feature: ExitAnimationFeature,
    },
}
