import { loadFeatures } from "../load-features"
import { ExitAnimationFeature } from "./exit"

let isLoaded = false

/**
 * Give every motion component the feature that runs `exit` animations.
 *
 * An exit only runs for a component that something keeps mounted after
 * React would remove it. So the code that can do that calls this, and an
 * app without that code doesn't bundle the feature.
 */
export const loadExitFeature = () => {
    if (isLoaded) return
    isLoaded = true
    loadFeatures({ exit: { Feature: ExitAnimationFeature } })
}
