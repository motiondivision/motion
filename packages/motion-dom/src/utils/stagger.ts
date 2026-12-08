import { Easing, easingDefinitionToFunction } from "motion-utils"
import { DynamicOption } from "../animation/types"

export type StaggerOrigin =
    | "first"
    | "last"
    | "center"
    | "edges"
    | "random"
    | number

export type StaggerOptions = {
    startDelay?: number
    from?: StaggerOrigin
    ease?: Easing
    /**
     * Treat elements as a grid of `[columns, rows]`, in reading order.
     * Delays are then based on the 2D distance from `from`.
     *
     * `"auto"` reads the grid from where the elements are on the page, so
     * responsive grids, wrapping rows and irregular layouts stagger by
     * their real distance from `from`. Distances are measured between
     * element centres, in steps of the average spacing between neighbours.
     * Where the elements aren't available, they're treated as one row.
     */
    grid?: [number, number] | "auto"
}

export function getOriginIndex(from: StaggerOrigin, total: number) {
    if (from === "first") {
        return 0
    } else {
        const lastIndex = total - 1
        return from === "last" ? lastIndex : lastIndex / 2
    }
}

const axis = (points: number[][], k: number, f = Math.min) =>
    f(...points.map((point) => point[k]))

/**
 * Each target's centre in steps of the average distance from an element to
 * its nearest neighbour, offset so the layout's bounds start at 0. Returns
 * nothing if any target isn't an element, or there's no layout to read.
 */
function measure(targets?: readonly any[]) {
    const points = targets?.map((target) => {
        const box = target?.getBoundingClientRect?.()
        return box && [box.left + box.width / 2, box.top + box.height / 2]
    })

    if (!points?.every(Boolean)) return

    let unit = 0
    for (const [x, y] of points) {
        unit += Math.min(
            ...points.map(([u, v]) => Math.hypot(u - x, v - y) || Infinity)
        )
    }
    unit /= points.length

    /**
     * Elements that all share one centre, such as hidden or detached ones,
     * have no layout to read.
     */
    if (unit === Infinity) return

    const minX = axis(points, 0)
    const minY = axis(points, 1)

    return points.map(([x, y]) => [(x - minX) / unit, (y - minY) / unit])
}

export function stagger(
    duration: number = 0.1,
    { startDelay = 0, from = 0, ease, grid }: StaggerOptions = {}
): DynamicOption<number> {
    /**
     * Distances from the origin for each element count. The final entry
     * holds the distance used to normalise easing.
     */
    let cache: { [total: number]: number[] } = {}
    let measured: readonly unknown[] | undefined
    let points: number[][] | undefined

    return (i: number, total: number, targets?: readonly unknown[]) => {
        /**
         * With grid: "auto", measure each new set of targets once.
         */
        if (grid === "auto" && targets !== measured) {
            measured = targets
            points = measure(targets)
            cache = {}
        }

        let distances = cache[total]

        if (!distances) {
            const isGrid = typeof grid === "object"
            const [columns, rows] = isGrid ? grid : [Infinity, 1]
            const at = (j: number) =>
                points?.[j] || [j % columns, Math.floor(j / columns)]
            let lastX = Math.min(columns, total) - 1
            let lastY = Math.max(rows, Math.ceil(total / columns)) - 1

            if (points) {
                lastX = axis(points, 0, Math.max)
                lastY = axis(points, 1, Math.max)
            }

            const isIndex = typeof from === "number"
            const scale = from === "first" ? 0 : from === "last" ? 1 : 0.5
            const [originX, originY] = isIndex
                ? at(from)
                : [lastX * scale, lastY * scale]

            distances = cache[total] = []

            for (let j = 0; j < total; j++) {
                const [x, y] = at(j)
                const edgeX = Math.min(x, lastX - x)
                const edgeY = Math.min(y, lastY - y)

                if (from === "random") {
                    // Inside-out shuffle, so each element gets a distinct step
                    const k = (Math.random() * (j + 1)) | 0
                    distances[j] = distances[k]
                    distances[k] = j
                } else {
                    distances[j] =
                        from === "edges"
                            ? Math.min(
                                  lastX > 0.5 ? edgeX : edgeY,
                                  lastY > 0.5 ? edgeY : edgeX
                              )
                            : Math.hypot(x - originX, y - originY)
                }
            }

            distances.push(isGrid || points ? Math.max(...distances) : total)
        }

        let delay = duration * distances[i]
        const maxDelay = duration * distances[total]

        if (ease && maxDelay) {
            const easingFunction = easingDefinitionToFunction(ease)
            delay = easingFunction(delay / maxDelay) * maxDelay
        }

        return startDelay + delay
    }
}
