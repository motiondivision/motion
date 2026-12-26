import { floatRegex } from "../utils/float-regex"
import { singleColorRegex } from "../utils/single-color-regex"

/**
 * Returns true if the provided string is a color, ie rgba(0,0,0,0) or #000,
 * but false if a number or multiple colors
 */
export const isColorString = (type: string, testProp?: string) => (v: any) => {
    return Boolean(
        (typeof v === "string" &&
            v.startsWith(type) &&
            singleColorRegex.test(v)) ||
            (testProp &&
                v != null &&
                Object.prototype.hasOwnProperty.call(v, testProp))
    )
}

/**
 * The numbers in a color string.
 */
export const parseChannels = (v: string) => v.match(floatRegex)!.map(parseFloat)
