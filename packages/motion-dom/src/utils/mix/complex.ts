import { warning } from "motion-utils"
import { AnyResolvedKeyframe } from "../../animation/types"
import { isCSSVariableToken } from "../../animation/utils/is-css-variable"
import { color } from "../../value/types/color"
import { analyseComplexValue, ComplexValues } from "../../value/types/complex"
import { HSLA, RGBA } from "../../value/types/types"
import { mixColor } from "./color"
import { mixImmediate } from "./immediate"
import { createNumberMixer, mixSanitized } from "./number"
import { Mixer } from "./types"
import { invisibleValues, mixVisibility } from "./visibility"

type MixableArray = Array<number | RGBA | HSLA | string>
interface MixableObject {
    [key: string]: AnyResolvedKeyframe | RGBA | HSLA
}

export function getMixer<T>(a: T) {
    if (typeof a === "number") {
        return createNumberMixer
    } else if (typeof a === "string") {
        return isCSSVariableToken(a)
            ? mixImmediate
            : color.test(a)
            ? mixColor
            : mixComplex
    } else if (Array.isArray(a)) {
        return mixArray
    } else if (typeof a === "object") {
        return color.test(a) ? mixColor : mixObject
    }

    return mixImmediate
}

export function mixArray(a: MixableArray, b: MixableArray) {
    const output = [...a]
    const numValues = output.length

    const blendValue = a.map((v, i) => getMixer(v)(v as any, b[i] as any))

    return (p: number) => {
        for (let i = 0; i < numValues; i++) {
            output[i] = blendValue[i](p) as any
        }
        return output
    }
}

export function mixObject(a: MixableObject, b: MixableObject) {
    const output = { ...a, ...b }
    const blendValue: { [key: string]: (v: number) => any } = {}

    for (const key in output) {
        if (a[key] !== undefined && b[key] !== undefined) {
            blendValue[key] = getMixer(a[key])(
                a[key] as any,
                b[key] as any
            ) as any
        }
    }

    return (v: number) => {
        for (const key in blendValue) {
            output[key] = blendValue[key](v)
        }
        return output
    }
}

export const mixComplex = (
    origin: AnyResolvedKeyframe,
    target: AnyResolvedKeyframe
): Mixer<string> => {
    const { values } = analyseComplexValue(origin)
    const { values: targetValues, split } = analyseComplexValue(target)

    /**
     * Pair each target value with the next origin value of the same type:
     * numbers with numbers, colors with colors, variables with variables.
     */
    const byType: { [type: string]: ComplexValues } = {
        number: [],
        object: [],
        string: [],
    }
    values.reverse().forEach((value) => byType[typeof value].push(value))
    const originValues = targetValues.map((value) => byType[typeof value].pop())

    if (
        // Only numbers can be left without a pair, and only in the origin
        !byType.object.length &&
        !byType.string.length &&
        !originValues.includes(undefined)
    ) {
        if (
            !values.length &&
            !targetValues.length &&
            (invisibleValues.has(origin as string) ||
                invisibleValues.has(target as string))
        ) {
            return mixVisibility(origin as string, target as string)
        }

        const mixers = targetValues.map((value, i) =>
            (typeof value === "number"
                ? mixSanitized
                : typeof value === "string"
                ? mixImmediate
                : mixColor)(originValues[i] as any, value as any)
        )

        return (p: number) => {
            let output = split[0]
            for (let i = 0; i < mixers.length; i++) {
                output += mixers[i](p) + split[i + 1]
            }
            return output
        }
    } else {
        process.env.NODE_ENV !== "production" &&
            warning(
                true,
                `Complex values '${origin}' and '${target}' too different to mix. Ensure all colors are of the same type, and that each contains the same quantity of number and color values. Falling back to instant transition.`,
                "complex-values-different"
            )

        return mixImmediate(origin, target) as Mixer<string>
    }
}
