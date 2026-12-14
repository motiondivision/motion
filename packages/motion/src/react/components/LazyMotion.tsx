import { ReactNode, useContext, useEffect } from "react"
import { LazyContext, LazyContextProps } from "../context/LazyContext"
import { useConstant } from "../utils/use-constant"

type FeatureBundle = Record<string, any>
type FeatureLoader = () => Promise<FeatureBundle>

interface Props {
    children?: ReactNode
    features: FeatureBundle | FeatureLoader
    strict?: boolean
}

export type { Props as LazyProps }

/**
 * Provides features to the `m` (and `motion`) components inside it.
 * `features` is a bundle (`domAnimation`, `domMax` ...) or a function that
 * loads one, called once after the first render. Nested `LazyMotion`s add
 * their features to the outer ones'. Loading never re-renders the tree:
 * the context object stays the same and its `listeners` are told.
 *
 * `strict`: `motion` components inside throw (they should be `m`).
 */
export const LazyMotion = ({ children, features, strict = false }: Props) => {
    const parent = useContext(LazyContext)
    const context = useConstant<LazyContextProps>(() => ({
        strict,
        listeners: new Set(),
    }))
    const isLoader = typeof features === "function"
    const loaded = useConstant<{ current?: FeatureBundle; started?: boolean }>(
        () => ({})
    )

    context.strict = strict

    const merge = () => {
        const own = isLoader ? loaded.current : features
        context.features =
            parent.features || own ? { ...parent.features, ...own } : undefined
    }

    const notify = () => {
        merge()
        context.listeners!.forEach((listener) => listener())
    }

    merge()

    useEffect(() => {
        const unsubscribe = parent.listeners && add(parent.listeners, notify)
        if (isLoader && !loaded.started) {
            loaded.started = true
            ;(features as FeatureLoader)().then(
                (bundle) => {
                    loaded.current = bundle
                    notify()
                },
                (error) => {
                    if (process.env.NODE_ENV !== "production") {
                        console.warn(
                            "LazyMotion: failed to load features",
                            error
                        )
                    }
                }
            )
        }
        return unsubscribe
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return (
        <LazyContext.Provider value={context}>{children}</LazyContext.Provider>
    )
}

const add = (set: Set<VoidFunction>, listener: VoidFunction) => {
    set.add(listener)
    return () => {
        set.delete(listener)
    }
}
