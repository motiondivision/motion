/**
 * Taken from https://github.com/radix-ui/primitives/blob/main/packages/react/compose-refs/src/compose-refs.tsx
 */
import * as React from "react"

type PossibleRef<T> = React.Ref<T> | undefined

/**
 * Give a callback ref or ref object a value. Returns a callback ref's
 * cleanup function, if it has one.
 */
function setRef<T>(ref: PossibleRef<T>, value: T | null): unknown {
    if (typeof ref === "function") return ref(value)
    if (ref) (ref as React.MutableRefObject<T | null>).current = value
    return
}

/**
 * Compose callback refs and ref objects into one callback ref.
 */
const composeRefs =
    <T>(...refs: PossibleRef<T>[]): React.RefCallback<T> =>
    (node) => {
        const cleanups = refs.map((ref) => setRef(ref, node))

        // React <19 will log an error to the console if a callback ref returns
        // a value, so only return a cleanup if a user's ref returned one.
        if (cleanups.some((cleanup) => typeof cleanup === "function")) {
            return () =>
                cleanups.forEach((cleanup, i) =>
                    typeof cleanup === "function"
                        ? cleanup()
                        : setRef(refs[i], null)
                )
        }
    }

/**
 * A custom hook that composes multiple refs
 * Accepts callback refs and RefObject(s)
 */
export function useComposedRefs<T>(
    ...refs: PossibleRef<T>[]
): React.RefCallback<T> {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return React.useCallback(composeRefs(...refs), refs)
}
