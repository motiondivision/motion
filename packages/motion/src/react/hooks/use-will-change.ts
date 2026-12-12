import { transformProps } from "../../render/transform-props"
import { motionValue, type MotionValue } from "../../value/index"
import { useConstant } from "../utils/use-constant"
import { acceleratedValues } from "./utils/on-owner"

export interface WillChange extends MotionValue<string> {
    /** Notes that `key` animates. */
    add(key: string): void
}

const isLayerValue = (key: string) =>
    transformProps.has(key) || acceleratedValues.has(key)

/**
 * A motion value for `style={{ willChange }}`: `"auto"`, then
 * `"transform"` (for good) once the component starts animating a
 * transform or another compositor value (opacity, filter, clipPath).
 * Animations tell it each value they start through `add()`.
 */
export const useWillChange = (): WillChange =>
    useConstant(() => {
        const willChange = motionValue("auto") as WillChange
        willChange.add = (key) => {
            isLayerValue(key) && willChange.set("transform")
        }
        return willChange
    })
