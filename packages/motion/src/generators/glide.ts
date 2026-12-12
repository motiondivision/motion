import type { KeyframeGenerator } from "../animation/types"
import { inertia, type InertiaGeneratorOptions } from "./inertia"

export interface GlideOptions extends InertiaGeneratorOptions {
    /** Time constant in seconds. Default 0.325. */
    decay?: number
    restDistance?: number
    changeTarget?: (target: number) => number
}

/**
 * The legacy `glide` generator, mapped onto `inertia`.
 */
export const glide = ({
    decay = 0.325,
    restDistance,
    changeTarget,
    bounceStiffness = 100,
    ...options
}: GlideOptions): KeyframeGenerator<number> =>
    inertia({
        timeConstant: decay * 1000,
        restDelta: restDistance,
        modifyTarget: changeTarget,
        bounceStiffness,
        ...options,
    })
