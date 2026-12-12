import { useContext, useEffect, useState } from "react"
import { motionValue, type MotionValue } from "../../value/index"
import { MotionConfigContext } from "../context/MotionConfigContext"
import { useConstant } from "../utils/use-constant"

/**
 * A motion value made once per component instance, starting at `initial`.
 * Setting it updates what renders it without a React render (under
 * `MotionConfig isStatic`, a change renders the component again).
 */
export const useMotionValue = <T>(initial: T): MotionValue<T> => {
    const value = useConstant(() => motionValue(initial))
    const { isStatic } = useContext(MotionConfigContext)
    const [, rerender] = useState(initial)
    useEffect(
        () => (isStatic ? value.on("change", rerender) : undefined),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    )
    return value
}
