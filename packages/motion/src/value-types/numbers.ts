import { clamp } from "../utils/clamp"
import type { ValueType } from "./types"

export const number: ValueType<number> = {
    test: (v) => typeof v === "number",
    parse: parseFloat,
    transform: (v) => v,
}

export const alpha: ValueType<number> = {
    ...number,
    transform: (v) => clamp(0, 1, v),
}

export const scale: ValueType<number> = { ...number, default: 1 }
