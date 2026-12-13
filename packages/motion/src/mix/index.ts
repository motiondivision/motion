import { mixNumber } from "../utils/mix-number"
import { warning } from "../utils/errors"
import { analyseComplexValue, complexSignature } from "../value-types/complex"
import { sanitize } from "../value-types/utils"
import { mixRGBA } from "./color"
import { mixImmediate } from "./immediate"

export type Mixer<T> = (p: number) => T

type MixerFactory = (a: any, b: any) => Mixer<any>

const invisible = /* @__PURE__ */ new Set(["none", "hidden"])

const mixNumbers = (a: number, b: number) => (p: number) => mixNumber(a, b, p)

/**
 * A mixer per pair, writing into one reused output.
 */
const mixAll = (output: any, mixers: any) => (p: number) => {
    for (const key in mixers) output[key] = mixers[key](p)
    return output
}

export const mixArray = (a: any[], b: any[]): Mixer<any[]> =>
    mixAll(
        [...a],
        a.map((v, i) => getMixer(v)(v, b[i]))
    )

export const mixObject = (a: any, b: any): Mixer<any> => {
    const mixers: { [key: string]: Mixer<any> } = {}
    for (const key in a) {
        if (b[key] !== undefined) mixers[key] = getMixer(a[key])(a[key], b[key])
    }
    return mixAll({ ...a, ...b }, mixers)
}

/**
 * Mixers for each complex value type, each returning printable output.
 */
const typeMixers: { [type: string]: MixerFactory } = {
    number: (a: number, b: number) => (p: number) =>
        sanitize(mixNumber(a, b, p)),
    object: mixRGBA,
    string: mixImmediate,
}

let lastOrigin: string | undefined
let lastTarget: string | undefined
let lastMixer: Mixer<string>

/**
 * Mixers hold no state, so many values animating between the same two
 * strings (a stagger, a selector) share one.
 */
export const mixComplex = (origin: string, target: string): Mixer<string> =>
    origin === lastOrigin && target === lastTarget
        ? lastMixer
        : (lastMixer = createComplexMixer(
              (lastOrigin = origin),
              (lastTarget = target)
          ))

/**
 * Blend two complex strings (numbers, colours and CSS variables in any
 * text). Colours and variables must come in the same order; extra origin
 * numbers are ignored. Values line up
 * by type, so "#fff 0px" blends into "10px #000".
 */
const createComplexMixer = (origin: string, target: string): Mixer<string> => {
    const o = analyseComplexValue(origin)
    const t = analyseComplexValue(target)

    if (t.values.length) {
        /**
         * An origin with fewer numbers, and no functions, can still blend:
         * its numbers repeat for the missing ones, so "0px" blends into
         * "0px 100px 0px 100px".
         */
        const fewer = o.values.length < t.values.length
        if (
            complexSignature(o) === complexSignature(t) &&
            (!fewer || (o.values.length && !origin.includes("(")))
        ) {
            /**
             * Origin values by type, taken in order as each target value
             * asks for one of its type.
             */
            const pools: { [type: string]: any[] } = {}
            for (const v of o.values) (pools[typeof v] ||= []).push(v)
            const { split } = t
            const numbers = pools.number || []
            let n = 0
            const mixers = t.values.map((v) =>
                typeMixers[typeof v](
                    typeof v === "number"
                        ? numbers[n++ % numbers.length]
                        : pools[typeof v].shift(),
                    v
                )
            )
            const first = mixers[0]
            const before = split[0]
            const after = split[1]
            return mixers.length > 1
                ? (p) => {
                      let output = before
                      for (let i = 0; i < mixers.length; i++) {
                          output += mixers[i](p) + split[i + 1]
                      }
                      return output
                  }
                : // A lone colour needs no text around it.
                before || after || typeof t.values[0] !== "object"
                ? (p) => before + first(p) + after
                : first
        }
    } else if (
        !o.values.length &&
        (invisible.has(origin) || invisible.has(target))
    ) {
        /**
         * Between "visible" and "hidden" (or "block" and "none"), show the
         * visible one until the end.
         */
        const hidesOrigin = invisible.has(origin)
        return (p) =>
            p <= 0 ? origin : p >= 1 || hidesOrigin ? target : origin
    }
    if (process.env.NODE_ENV !== "production") {
        warning(
            origin === target,
            `Complex values '${origin}' and '${target}' too different to mix. Ensure all colors are of the same type, and that each contains the same quantity of number and color values. Named colors like 'red' are not animatable: use the equivalent color code instead. Falling back to instant transition.`,
            "complex-values-mismatch"
        )
    }
    return mixImmediate(origin, target)
}

export const getMixer = (a: any): MixerFactory =>
    ((
        {
            number: mixNumbers,
            string: mixComplex,
            object: Array.isArray(a) ? mixArray : mixObject,
        } as { [type: string]: MixerFactory }
    )[typeof a] || mixImmediate)

/**
 * Blend two values: numbers, unit strings, colours, complex strings, and
 * arrays or objects of those. With `p`, returns the blended value; without,
 * a function of progress.
 */
export function mix<T>(from: T, to: T): Mixer<T>
export function mix<T>(from: T, to: T, p: number): T
export function mix<T>(from: T, to: T, p?: number): Mixer<T> | T {
    const mixer = getMixer(from)(from, to)
    return p === undefined ? mixer : mixer(p)
}
