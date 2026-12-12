import { useEffect, useLayoutEffect } from "react"

/**
 * `useLayoutEffect` in the browser, `useEffect` on the server (no
 * `document`), so server rendering doesn't warn.
 */
export const useIsomorphicLayoutEffect: typeof useLayoutEffect = (
    effect,
    deps
) =>
    (typeof document === "undefined" ? useEffect : useLayoutEffect)(
        effect,
        deps
    )
