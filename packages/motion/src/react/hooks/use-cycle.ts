import { useCallback, useRef, useState } from "react"
import { wrap } from "../../utils/wrap"

export type Cycle = (index?: number) => void

/**
 * `[current, cycle]`: `cycle()` moves to the next item (after the last,
 * the first), `cycle(i)` to item `i`. Each change renders the component.
 */
export const useCycle = <T>(...items: T[]): [T, Cycle] => {
    const index = useRef(0)
    const [item, setItem] = useState(items[0])
    const cycle = useCallback(
        (next?: number) => {
            index.current =
                typeof next === "number"
                    ? next
                    : wrap(0, items.length, index.current + 1)
            setItem(items[index.current])
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [items.length, ...items]
    )
    return [item, cycle]
}
