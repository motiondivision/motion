import { Box } from "motion-utils"
import { ReorderAxis } from "../types"

/**
 * This runs for each item in each layout, so it reads the layouts once: some
 * pair is separated on an axis if a layout starts after the earliest end, or
 * ends before the latest start, of those before it.
 */
export function detectAxis(layouts: Box[]): ReorderAxis {
    const isSeparated = (axis: "x" | "y") => {
        let firstEnd = Infinity
        let lastStart = -Infinity

        return layouts.some(({ [axis]: { min, max } }) => {
            if (min >= firstEnd || max <= lastStart) return true

            firstEnd = Math.min(firstEnd, max)
            lastStart = Math.max(lastStart, min)
        })
    }

    return isSeparated("x") ? (isSeparated("y") ? "xy" : "x") : "y"
}
