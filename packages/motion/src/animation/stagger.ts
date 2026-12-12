import { easingDefinitionToFunction } from "../easing/map"
import type { DynamicOption, Easing, StaggerOrigin } from "./types"

export interface StaggerOptions {
    startDelay?: number
    from?: StaggerOrigin
    ease?: Easing
    /** [columns, rows]; rows grow to fit every element. */
    grid?: [number, number]
}

const shuffle = (total: number) => {
    const order = Array.from({ length: total }, (_, i) => i)
    for (let i = total - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const swap = order[i]
        order[i] = order[j]
        order[j] = swap
    }
    return order
}

/**
 * A `delay` function: element `index` of `total` waits `startDelay` plus
 * `each` seconds per step of distance from the `from` element (or cell).
 */
export function stagger(
    each = 0.1,
    { startDelay = 0, from = 0, ease, grid }: StaggerOptions = {}
): DynamicOption<number> {
    const randomOrders: { [total: number]: number[] } = {}
    const maxDistances: { [total: number]: number } = {}

    const distance = (i: number, total: number): number => {
        if (from === "random") {
            return (randomOrders[total] ||= shuffle(total))[i]
        }
        if (!grid) {
            const last = total - 1
            return from === "edges"
                ? Math.min(i, last - i)
                : Math.abs(
                      i -
                          (from === "first"
                              ? 0
                              : from === "last"
                              ? last
                              : from === "center"
                              ? last / 2
                              : from)
                  )
        }
        const columns = grid[0]
        const rows = Math.max(grid[1], Math.ceil(total / columns))
        const x = i % columns
        const y = Math.floor(i / columns)
        if (from === "edges") {
            const sides: number[] = []
            columns > 1 && sides.push(x, columns - 1 - x)
            rows > 1 && sides.push(y, rows - 1 - y)
            return sides.length ? Math.min(...sides) : 0
        }
        const [originX, originY] =
            from === "first"
                ? [0, 0]
                : from === "last"
                ? [columns - 1, rows - 1]
                : from === "center"
                ? [(columns - 1) / 2, (rows - 1) / 2]
                : [from % columns, Math.floor(from / columns)]
        return Math.hypot(x - originX, y - originY)
    }

    return (i, total) => {
        let delay = each * distance(i, total)
        if (ease) {
            /**
             * Ease across the whole stagger: the farthest cell in a grid,
             * the element count in a list.
             */
            let max = total
            if (grid && from !== "random") {
                if (maxDistances[total] === undefined) {
                    max = 0
                    for (let j = 0; j < total; j++) {
                        max = Math.max(max, distance(j, total))
                    }
                    maxDistances[total] = max
                }
                max = maxDistances[total]
            }
            const maxDelay = each * max
            delay =
                maxDelay * easingDefinitionToFunction(ease)(delay / maxDelay)
        }
        return startDelay + delay
    }
}
