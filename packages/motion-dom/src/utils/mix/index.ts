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
 * The last few pairs of strings and their mixers. Elements that animate
 * together often animate between the same strings, and a string's mixer keeps
 * nothing between calls, so they can share one.
 */
const recentMixers: Array<{ from: string; to: string; mixer: Mixer<any> }> = []
let nextMixer = 0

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
        const mixer = mixUnit(from, to)
        if (mixer) return mixer as Mixer<T>

        let recent = recentMixers.find((r) => r.from === from && r.to === to)
        if (!recent) {
            recent = {
                from,
                to,
                mixer: getMixer(from)(from as any, to as any) as Mixer<any>,
            }
            recentMixers[nextMixer++ % 4] = recent
        }

        return recent.mixer
    }

    return getMixer(from)(from as any, to as any) as Mixer<T>
}
