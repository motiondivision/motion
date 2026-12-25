import { hasComplexValues } from "../../../value/types/complex"
import { getAnimatableNone } from "../../../value/types/utils/animatable-none"
import { isNone } from "./is-none"
import { AnyResolvedKeyframe } from "../../types"
import { UnresolvedKeyframes } from "../KeyframesResolver"

/**
 * If we encounter keyframes like "none" or "0" and we also have keyframes like
 * "#fff" or "200px 200px" we want to find a keyframe to serve as a template for
 * the "none" keyframes. In this case "#fff" or "200px 200px" - then these get turned into
 * zero equivalents, i.e. "#fff0" or "0px 0px".
 */
export function makeNoneKeyframesAnimatable(
    unresolvedKeyframes: UnresolvedKeyframes<AnyResolvedKeyframe>,
    name: string
) {
    if (!unresolvedKeyframes.some(isNone)) return

    const template = unresolvedKeyframes.find(
        (keyframe) =>
            typeof keyframe === "string" &&
            keyframe !== "0" &&
            hasComplexValues(keyframe)
    ) as string | undefined

    template &&
        unresolvedKeyframes.forEach((keyframe, i) => {
            /**
             * A zero-valued template like "0%" is already its own
             * animatable none, so there's nothing to derive.
             */
            if (isNone(keyframe) && keyframe !== template) {
                unresolvedKeyframes[i] = getAnimatableNone(name, template)
            }
        })
}
