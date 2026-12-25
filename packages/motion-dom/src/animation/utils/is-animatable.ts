import { complex } from "../../value/types/complex"
import { ValueKeyframesDefinition } from "../types"

/**
 * Check if a value is animatable. Examples:
 *
 * ✅: 100, "100px", "#fff"
 * ❌: "block", "url(2.jpg)"
 * @param value
 *
 * @internal
 */
export const isAnimatable = (
    value: ValueKeyframesDefinition,
    name?: string
) => {
    // If the list of keys that might be non-animatable grows, replace with Set
    return (
        name !== "zIndex" &&
        // Numbers and keyframes arrays can be animated
        (typeof value === "number" ||
            Array.isArray(value) ||
            // As can strings with numbers and/or colors
            (typeof value === "string" &&
                (complex.test(value) || value === "0") &&
                !value.startsWith("url(")))
    )
}
