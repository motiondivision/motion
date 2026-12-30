import { color } from "../../value/types/color"
import {
    analyseComplexValue,
    buildTransformer,
    ComplexValues,
} from "../../value/types/complex"
import { mixNumber } from "../../utils/mix/number"
import type { ScaleCorrectorDefinition } from "./types"

/**
 * The last shadow parsed. A shadow is usually static while its element's
 * layout animates, so it's parsed once rather than every frame.
 */
let lastShadow: string | undefined
let lastValues: ComplexValues
let lastTemplate: (v: ComplexValues) => string

export const correctBoxShadow: ScaleCorrectorDefinition = {
    correct: (latest: string, { treeScale, projectionDelta }) => {
        if (latest !== lastShadow) {
            const info = analyseComplexValue(latest)
            lastShadow = latest
            lastValues = info.values
            lastTemplate = buildTransformer(info)

            // The color doesn't scale, so it's turned into a string here
            for (let i = 0; i < lastValues.length; i++) {
                const value = lastValues[i]
                if (typeof value !== "number") {
                    lastValues[i] = color.transform(value)
                }
            }
        }

        // TODO: Doesn't support multiple shadows
        if (lastValues.length > 5) return latest

        const shadow = lastValues.slice() as number[]
        const offset = typeof shadow[0] !== "number" ? 1 : 0

        // Calculate the overall context scale
        const xScale = projectionDelta!.x.scale * treeScale!.x
        const yScale = projectionDelta!.y.scale * treeScale!.y

        // Scale x/y
        shadow[offset] /= xScale
        shadow[1 + offset] /= yScale

        /**
         * Ideally we'd correct x and y scales individually, but because blur and
         * spread apply to both we have to take a scale average and apply that instead.
         * We could potentially improve the outcome of this by incorporating the ratio between
         * the two scales.
         */
        const averageScale = mixNumber(xScale, yScale, 0.5)

        // Blur and spread
        for (let i = 2 + offset; i < 4 + offset; i++) {
            if (typeof shadow[i] === "number") shadow[i] /= averageScale
        }

        return lastTemplate(shadow)
    },
}
