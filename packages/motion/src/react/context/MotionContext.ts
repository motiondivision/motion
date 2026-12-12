import { createContext } from "react"

/**
 * What a motion component passes to its motion descendants: the variant
 * labels they inherit and its visual element.
 */
export interface MotionContextProps {
    visualElement?: any
    initial?: false | string | string[]
    animate?: string | string[]
}

export const MotionContext = /* @__PURE__ */ createContext<MotionContextProps>(
    {}
)
