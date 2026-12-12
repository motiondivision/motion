import { transformProps } from "../../render/transform-props"
import { motionValue, type MotionValue } from "../../value/index"
import { useConstant } from "../utils/use-constant"
import { acceleratedValues, onOwner } from "./utils/on-owner"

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
 */
export const useWillChange = (): WillChange =>
    useConstant(() => {
        const willChange = motionValue("auto") as WillChange
        willChange.add = (key) => {
            isLayerValue(key) && willChange.set("transform")
        }
        /**
         * Once a visual element renders it, it watches the element's
         * values for animations.
         */
        onOwner(willChange, (visualElement) => {
            const watch = (value: MotionValue, key: string) =>
                isLayerValue(key) &&
                value.on("animationStart", () => willChange.add(key))
            visualElement.values.forEach(watch)
            const { addValue } = visualElement
            visualElement.addValue = function (
                key: string,
                value: MotionValue
            ) {
                const isNew = this.values.get(key) !== value
                addValue.call(this, key, value)
                isNew && watch(value, key)
            }
        })
        return willChange
    })
