"use client"

import {
    splitText,
    type SplitTextCallback,
    type SplitTextOptions,
    type SplitTextResult,
} from "motion-dom"
import { RefObject, useEffect, useRef } from "react"

/**
 * Splits the text in `ref` into chars, words and lines once fonts have
 * loaded, makes the element visible and calls `onSplit` with the result.
 * It splits again whenever the element's width changes or a font loads.
 * Return an animation from `onSplit` and the next split continues it, or
 * return a function to run before the next split.
 *
 * On unmount, the animation is stopped and React's original nodes are put
 * back. React does not know about the split, so give the element a `key`
 * from its text if the text changes, or use `<SplitText>`.
 *
 * ```jsx
 * const ref = useRef(null)
 *
 * useSplitText(ref, ({ words }) =>
 *     animate(words, { y: ["100%", 0] }, { delay: stagger(0.04) }),
 *     { mask: true }
 * )
 *
 * return <h1 ref={ref} style={{ visibility: "hidden" }}>Hello world</h1>
 * ```
 */
export function useSplitText(
    ref: RefObject<HTMLElement | null>,
    onSplit?: SplitTextCallback,
    {
        splitBy,
        preserveHyphens,
        mask,
        charClass,
        wordClass,
        lineClass,
    }: SplitTextOptions = {}
) {
    const callback = useRef(onSplit)
    callback.current = onSplit

    useEffect(() => {
        const element = ref.current
        if (!element) return

        let result: SplitTextResult | undefined
        let active = true

        Promise.resolve(document.fonts?.ready).then(() => {
            if (!active) return
            result = splitText(element, (split) => callback.current?.(split), {
                splitBy,
                preserveHyphens,
                mask,
                charClass,
                wordClass,
                lineClass,
            })
            element.style.visibility = "visible"
        })

        return () => {
            active = false
            result?.revert()
        }
    }, [splitBy, preserveHyphens, mask, charClass, wordClass, lineClass])
}
