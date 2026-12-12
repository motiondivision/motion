/**
 * A CSS number: optional sign, digits with an optional fraction, and an
 * optional exponent (CSS allows 1e-7, and JavaScript prints small numbers
 * that way).
 */
export const numberSource = "-?\\d*\\.?\\d+(?:e[-+]?\\d+)?"

export const floatRegex = /* @__PURE__ */ new RegExp(numberSource, "gi")

/**
 * Round to five decimals, which removes floating point noise from
 * generated strings ("0.30000000000000004").
 */
export const sanitize = (v: number): number => Math.round(v * 1e5) / 1e5
