import { getMixer } from "./complex"
import { sanitize } from "../../value/types/utils/sanitize"
import { mixNumber as mixNumberImmediate } from "./number"
import { Mixer } from "./types"

/**
 * A single number with an optional unit, e.g. "50%", "-10px", ".5em".
 * Exponents don't match, so they fall through to the complex mixer.
 */
const unitValue = /^-?(?:\d+(?:\.\d*)?|\.\d+)([a-z%]*)$/iu

/**
 * Most CSS values Motion mixes are a single number with a unit. Mixing
 * these directly produces the same output as the complex mixer
 * ("25%", "0.33333px") without tokenising both strings.
 */
function mixUnit(from: string, to: string): Mixer<string> | undefined {
    const target = unitValue.test(from) && unitValue.exec(to)
    if (target) {
        const a = parseFloat(from)
        const b = parseFloat(to)
        const unit = target[1]
        return (p: number) => sanitize(mixNumberImmediate(a, b, p)) + unit
    }
}

/**
 * Elements that animate together often animate between the same strings.
 * A string's mixer keeps nothing between calls, so they share one.
 */
const stringMixers = /* @__PURE__ */ new Map<string, Mixer<any>>()

export function mix<T>(from: T, to: T): Mixer<T>
export function mix(from: number, to: number, p: number): number
export function mix<T>(from: T, to: T, p?: T): Mixer<T> | number {
    if (
        typeof from === "number" &&
        typeof to === "number" &&
        typeof p === "number"
    ) {
        return mixNumberImmediate(from, to, p)
    }

    if (typeof from === "string" && typeof to === "string") {
        const key = from + "\0" + to
        let mixer: Mixer<any> | undefined =
            mixUnit(from, to) || stringMixers.get(key)

        if (!mixer) {
            mixer = getMixer(from)(from as any, to as any) as Mixer<any>
            // Interrupted animations each start from a new string
            if (stringMixers.size > 20) stringMixers.clear()
            stringMixers.set(key, mixer)
        }

        return mixer
    }

    return getMixer(from)(from as any, to as any) as Mixer<T>
}
