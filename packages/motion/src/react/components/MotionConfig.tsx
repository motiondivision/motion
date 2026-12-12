import { useContext, useRef } from "react"
import {
    MotionConfigContext,
    MotionConfigContextProps,
} from "../context/MotionConfigContext"
import type { MotionConfigProps } from "../types"
import { useConstant } from "../utils/use-constant"

const isEqual = (a: any, b: any): boolean => {
    if (a === b) return true
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false
    const keys = Object.keys(a)
    if (keys.length !== Object.keys(b).length) return false
    for (const key of keys) if (!isEqual(a[key], b[key])) return false
    return true
}

/**
 * Sets options for every `motion` / `m` component inside it. Props it sets
 * override those of an outer `MotionConfig`; `transition` replaces the
 * outer one unless it has `inherit: true`, which merges it over the outer
 * one. The context value only changes when the options change by value.
 */
export const MotionConfig = ({ children, ...props }: MotionConfigProps) => {
    const parent = useContext(MotionConfigContext)
    const config: MotionConfigContextProps = { ...parent }

    for (const key in props) {
        const value = (props as any)[key]
        if (value !== undefined) (config as any)[key] = value
    }

    const { transition } = props
    if (transition?.inherit) {
        const { inherit, ...rest } = transition
        config.transition = { ...parent.transition, ...rest }
    }

    /**
     * `isStatic` is fixed for the lifetime of the component.
     */
    config.isStatic = useConstant(() => config.isStatic)

    const cached = useRef(config)
    if (!isEqual(cached.current, config)) cached.current = config

    return (
        <MotionConfigContext.Provider value={cached.current}>
            {children}
        </MotionConfigContext.Provider>
    )
}
