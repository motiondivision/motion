import { pipe, warning } from "motion-utils"
import { AnyResolvedKeyframe } from "../../animation/types"
import { isCSSVariableToken } from "../../animation/utils/is-css-variable"
import { color } from "../../value/types/color"
import {
    analyseComplexValue,
    buildTransformer,
    ComplexValueInfo,
    ComplexValues,
} from "../../value/types/complex"
import { HSLA, RGBA } from "../../value/types/types"
import { mixColor } from "./color"
import { mixImmediate } from "./immediate"
import { createNumberMixer } from "./number"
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

/**
 * The values of one type, in order.
 */
const valuesOf = ({ values, types }: ComplexValueInfo, type: string) =>
    values.filter((_, i) => types[i] === type)

/**
 * The origin's values in the order of the target's types.
 */
function matchOrder(
    origin: ComplexValueInfo,
    { types }: ComplexValueInfo
): ComplexValues {
    const indexes = { color: 0, var: 0, number: 0 }
    const byType: { [type: string]: ComplexValues } = {}
    return types.map(
        (type) =>
            (byType[type] ||= valuesOf(origin, type))[indexes[type]++] ?? 0
    )
}

export const mixComplex = (
    origin: AnyResolvedKeyframe,
    target: AnyResolvedKeyframe
) => {
    const originStats = analyseComplexValue(origin)
    const targetStats = analyseComplexValue(target)
    const extra = (type: string) =>
        valuesOf(originStats, type).length - valuesOf(targetStats, type).length
    const canInterpolate =
        !extra("var") && !extra("color") && extra("number") >= 0

    if (canInterpolate) {
        if (
            (invisibleValues.has(origin as string) &&
                !targetStats.values.length) ||
            (invisibleValues.has(target as string) &&
                !originStats.values.length)
        ) {
            return mixVisibility(origin as string, target as string)
        }

        return pipe(
            mixArray(matchOrder(originStats, targetStats), targetStats.values),
            buildTransformer(targetStats)
        )
    } else {
        process.env.NODE_ENV !== "production" &&
            warning(
                true,
                `Complex values '${origin}' and '${target}' too different to mix. Ensure all colors are of the same type, and that each contains the same quantity of number and color values. Falling back to instant transition.`,
                "complex-values-different"
            )

        return mixImmediate(origin, target)
    }
}
