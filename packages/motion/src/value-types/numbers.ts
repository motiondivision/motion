import { clamp } from "../utils/clamp"
import type { ValueType } from "./types"

const test = (v: any) => typeof v === "number"
const transform = (v: number) => v

// Object literals, not spreads: a spread at module scope stops tree-shaking
export const number: ValueType<number> = { test, parse: parseFloat, transform }

export const alpha: ValueType<number> = {
    test,
    parse: parseFloat,
    transform: (v) => clamp(0, 1, v),
}

export const scale: ValueType<number> = {
    test,
    parse: parseFloat,
    transform,
    default: 1,
}
