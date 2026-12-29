import { analyseComplexValue, buildTransformer, complex } from "."
import { AnyResolvedKeyframe } from "../../../animation/types"
import { getNoneValues } from "./none"

export const mask = /* @__PURE__ */ Object.assign({}, complex, {
    getAnimatableNone: (v: AnyResolvedKeyframe) => {
        const info = analyseComplexValue(v)
        return buildTransformer(info)(getNoneValues(info, 1))
    },
})
