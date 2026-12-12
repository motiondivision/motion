import { useRef } from "react"

/**
 * Creates a value once per component instance.
 */
export const useConstant = <T>(init: () => T): T => {
    const ref = useRef<T | null>(null)
    if (ref.current === null) ref.current = init()
    return ref.current
}
