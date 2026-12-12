import { Ref, useMemo } from "react"

type AnyRef<T> = Ref<T> | undefined | ((instance: T | null) => any)

const setRef = <T>(ref: AnyRef<T>, value: T | null): unknown =>
    typeof ref === "function"
        ? ref(value)
        : ref && ((ref as { current: T | null }).current = value)

/**
 * One callback ref that sets every given ref. When React detaches it, each
 * ref is cleared, or, if its callback returned a cleanup function (React 19
 * style), that cleanup runs instead. The cleanups are kept here and run
 * on detach, so this works the same with React 18 and 19.
 */
export const composeRefs = <T>(...refs: AnyRef<T>[]) => {
    let cleanups: unknown[] = []
    return (instance: T | null) => {
        if (instance) {
            cleanups = refs.map((ref) => setRef(ref, instance))
        } else {
            refs.forEach((ref, i) =>
                typeof cleanups[i] === "function"
                    ? (cleanups[i] as VoidFunction)()
                    : setRef(ref, null)
            )
            cleanups = []
        }
    }
}

/**
 * A stable callback ref (same function while the refs are the same) that
 * sets every given ref. `null` and `undefined` refs are skipped.
 */
export const useComposedRefs = <T>(...refs: AnyRef<T>[]) =>
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useMemo(() => composeRefs(...refs), refs)
