import { createContext } from "react"

/**
 * Provided by `LazyMotion`. The object is stable for the lifetime of the
 * `LazyMotion`, so loading features never re-renders the tree (a re-render
 * would break a Suspense boundary that is still hydrating).
 *
 * - `features`: the feature definitions available here (this
 *   `LazyMotion`'s merged over its ancestors'), or undefined until loaded.
 * - `listeners`: called with no argument whenever `features` changes.
 */
export interface LazyContextProps {
    strict: boolean
    features?: Record<string, any>
    listeners?: Set<VoidFunction>
}

export const LazyContext = /* @__PURE__ */ createContext<LazyContextProps>({
    strict: false,
})
