import { useCallback, useRef, useState } from "react"
import { wrap } from "../../utils/wrap"

export type Cycle = (index?: number) => void

/**
 * `[current, cycle]`: `cycle()` moves to the next item (after the last,
 * the first), `cycle(i)` to item `i`. Each change renders the component.
 * `cycle` keeps its identity and uses the latest items.
 */
export const useCycle = <T>(...items: T[]): [T, Cycle] => {
    const index = useRef(0)
    const latest = useRef(items)
    latest.current = items
    const [item, setItem] = useState(items[0])
    const cycle = useCallback((next?: number) => {
        const list = latest.current
        index.current =
            typeof next === "number"
                ? next
                : wrap(0, list.length, index.current + 1)
        setItem(list[index.current])
    }, [])
    return [item, cycle]
}
