import { isMotionValue, type MotionValue } from "../../value/index"
import { useComputed } from "./use-computed"

/**
 * A motion value that combines a template string with the latest values of
 * the motion values in it, updated (once per frame) when they change:
 * ``useMotionTemplate`translateX(${x}px)` ``.
 */
export const useMotionTemplate = (
    fragments: TemplateStringsArray,
    ...values: Array<MotionValue | string | number>
): MotionValue<string> =>
    useComputed(() => {
        let output = fragments[0]
        for (let i = 0; i < values.length; i++) {
            const value = values[i]
            output +=
                (isMotionValue(value) ? value.get() : value) + fragments[i + 1]
        }
        return output
    })
