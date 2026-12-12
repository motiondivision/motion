import type { MotionValue } from "../../value/index"
import { useAnimationFrame } from "./use-animation-frame"
import { useMotionValue } from "./use-motion-value"

/**
 * A motion value of the ms since the component first rendered a frame,
 * updated every frame.
 */
export const useTime = (): MotionValue<number> => {
    const time = useMotionValue(0)
    useAnimationFrame((t) => time.set(t))
    return time
}
