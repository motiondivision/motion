import { type DependencyList, type RefObject, useRef } from "react"
import { scopeMotion } from "../../scope/scope-motion"
import type { MotionScope, ScopeOptions, ScopeSetup } from "../../scope/types"
import { useIsomorphicLayoutEffect } from "../utils/use-isomorphic-effect"

export interface UseScopeMotionOptions extends ScopeOptions {
    /** Cancels the scope and runs setup again when one of these changes. */
    deps?: DependencyList
}

/**
 * `scopeMotion` for a component: setup runs once after mount (before
 * paint), with selectors resolving inside `ref`. The scope is cancelled on
 * unmount and rebuilt when `deps` change. Returns a ref to the current scope.
 */
export const useScopeMotion = (
    ref: RefObject<Element | null>,
    setup: ScopeSetup,
    { deps = [], ...options }: UseScopeMotionOptions = {}
): RefObject<MotionScope | null> => {
    const scope = useRef<MotionScope | null>(null)
    useIsomorphicLayoutEffect(() => {
        const current = (scope.current = scopeMotion(
            ref.current,
            setup,
            options
        ))
        return () => {
            current.cancel()
            scope.current = null
        }
    }, deps)
    return scope
}
