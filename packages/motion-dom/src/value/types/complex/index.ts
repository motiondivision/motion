import { AnyResolvedKeyframe } from "../../../animation/types"
import { CSSVariableToken } from "../../../animation/utils/is-css-variable"
import { color } from "../color"
import { Color } from "../types"
import { sanitize } from "../utils/sanitize"

/**
 * Matches any number, or a hex color without digits. Every rgb() and hsl()
 * color has a digit, so this finds each value complexRegex does.
 */
const hasValue = /\d|#[a-f]{3}/i

function test(v: any) {
    return isNaN(v) && typeof v === "string" && hasComplexValues(v)
}

const SPLIT_TOKEN = "${}"

/**
 * Numbers are parsed as numbers and colors as objects. CSS variables are
 * kept as strings.
 */
export type ComplexValues = Array<
    CSSVariableToken | AnyResolvedKeyframe | Color
>

export interface ComplexValueInfo {
    values: ComplexValues
    split: string[]
}

// this regex consists of the `singleCssVariableRegex|rgbHSLValueRegex|digitRegex`.
// The lookahead skips digits in function names, like the 3 in matrix3d(.
const complexRegex =
    /var\s*\(\s*--(?:[\w-]+\s*|[\w-]+\s*,(?:\s*[^)(\s]|\s*\((?:[^)(]|\([^)(]*\))*\))+\s*)\)|#[\da-f]{3,8}|(?:rgb|hsl)a?\((?:-?[\d.]+(?:e[-+]?\d+)?%?[,\s]+){2}-?[\d.]+(?:e[-+]?\d+)?%?\s*(?:[,/]\s*)?(?:(?:\b\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?)?%?\)|-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?(?![a-z]*\()/giu

/**
 * Whether analyseComplexValue(value) would find any values, without
 * tokenising the string. CSS variables are resolved before this is
 * used, so it's enough to look for a number or a color.
 */
export function hasComplexValues(value: AnyResolvedKeyframe) {
    return hasValue.test(value.toString())
}

export function analyseComplexValue(
    value: AnyResolvedKeyframe
): ComplexValueInfo {
    const values: ComplexValues = []

    const split = value
        .toString()
        .replace(complexRegex, (token) => {
            const number = parseFloat(token)
            values.push(
                !isNaN(number)
                    ? number
                    : color.test(token)
                    ? color.parse(token)
                    : token
            )
            return SPLIT_TOKEN
        })
        .split(SPLIT_TOKEN)

    return { values, split }
}

function parseComplexValue(v: AnyResolvedKeyframe) {
    return analyseComplexValue(v).values
}

export function buildTransformer({ split }: ComplexValueInfo) {
    return (v: ComplexValues) => {
        let output = split[0]
        for (let i = 1; i < split.length; i++) {
            const value = v[i - 1]
            output +=
                (typeof value === "number"
                    ? sanitize(value)
                    : color.transform(value)) + split[i]
        }

        return output
    }
}

function createTransformer(source: AnyResolvedKeyframe) {
    return buildTransformer(analyseComplexValue(source))
}

/**
 * Convert a parsed value to its zero equivalent, but preserve numbers
 * that act as divisors in CSS calc() expressions.
 *
 * analyseComplexValue extracts numbers from CSS strings and puts the
 * surrounding text into a `split` template array. For example:
 *   "calc(var(--gap) / 5)"  →  values: [var(--gap), 5]
 *                               split:  ["calc(", " / ", ")"]
 *
 * When building a zero-equivalent for animation, naively zeroing all
 * numbers turns the divisor into 0 → "calc(var(--gap) / 0)" → NaN.
 * We detect this by checking whether the text preceding a number
 * (split[i]) ends with "/" — the CSS calc division operator.
 */
const convertToZero = (
    value: ComplexValues[number],
    splitBefore: string
): ComplexValues[number] => {
    if (typeof value === "number") {
        return splitBefore?.trim().endsWith("/") ? value : 0
    }
    return typeof value === "object" ? { ...value, alpha: 0 } : value
}

function getAnimatableNone(v: AnyResolvedKeyframe) {
    const info = analyseComplexValue(v)
    const transformer = buildTransformer(info)
    return transformer(
        info.values.map((value, i) => convertToZero(value, info.split[i]))
    )
}

export const complex = {
    test,
    parse: parseComplexValue,
    createTransformer,
    getAnimatableNone,
}
