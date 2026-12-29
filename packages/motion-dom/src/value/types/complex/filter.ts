import { complex } from "."

/**
 * Only replace simple numeric filter arguments. Nested functions like
 * drop-shadow(... rgba(...)) and references like url(#filter2) must stay intact.
 */
const numericFilter =
    /\b(blur|brightness|contrast|grayscale|hue-rotate|invert|opacity|saturate|sepia)\(\s*[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?([a-z%]*)\s*\)/giu

const maxDefaults = /* @__PURE__ */ new Set([
    "brightness",
    "contrast",
    "saturate",
    "opacity",
])

export const filter = /* @__PURE__ */ Object.assign({}, complex, {
    getAnimatableNone: (v: string) =>
        v.replace(numericFilter, (_, name, unit) => {
            const neutral = maxDefaults.has(name.toLowerCase())
                ? unit === "%"
                    ? 100
                    : 1
                : 0
            return name + "(" + neutral + unit + ")"
        }),
})
