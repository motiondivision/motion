import { createContext } from "react"
import type { Transition } from "../../animation/types"
import type { Point } from "../types"

export interface MotionConfigContextProps {
    transition?: Transition
    reducedMotion: "user" | "always" | "never"
    transformPagePoint: (point: Point) => Point
    isStatic: boolean
    nonce?: string
    skipAnimations?: boolean
    isValidProp?: (key: string) => boolean
}

/**
 * The options `MotionConfig` provides. Outside any `MotionConfig` this is
 * the default object (never null).
 */
export const MotionConfigContext =
    /* @__PURE__ */ createContext<MotionConfigContextProps>({
        transformPagePoint: (p) => p,
        isStatic: false,
        reducedMotion: "never",
    })
