import type { ValueType } from "./types"
import { complex } from "./complex"
import { floatRegex } from "./utils"

/**
 * Filters whose "no effect" value is 1 (or 100%) rather than 0.
 */
const identityOne = /* @__PURE__ */ new Set([
    "brightness",
    "contrast",
    "saturate",
    "opacity",
])

const filterFunctionNone = (v: string) => {
    const [name, value] = v.slice(0, -1).split("(")
    if (name === "drop-shadow") return v
    const [n] = value.match(floatRegex) || []
    if (!n) return v
    const unit = value.replace(n, "")
    let none = identityOne.has(name) ? 1 : 0
    if (n !== value) none *= 100
    return name + "(" + none + unit + ")"
}

export const filter: ValueType = /* @__PURE__ */ Object.assign({}, complex, {
    getAnimatableNone: (v: string) => {
        const functions = v.match(/\b[a-z-]*\(.*?\)/g)
        return functions ? functions.map(filterFunctionNone).join(" ") : v
    },
})
