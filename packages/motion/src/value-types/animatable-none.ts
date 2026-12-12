import { complex, getMaskNone } from "./complex"
import { filter } from "./filter"

/**
 * The "no effect" version of a value, used as the start of an animation
 * from `none` (or from nothing): numbers become 0, colours transparent,
 * filters their identity value.
 */
export const getAnimatableNone = (key: string, value: string | number) =>
    typeof value === "number"
        ? 0
        : /filter/i.test(key)
        ? filter.getAnimatableNone!(value)
        : /mask/i.test(key)
        ? getMaskNone(value)
        : complex.getAnimatableNone!(value)
