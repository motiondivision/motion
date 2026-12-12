export interface ProjectionMetrics {
    nodes: number
    calculatedTargetDeltas: number
    calculatedProjections: number
}

export interface Stats {
    layoutProjection: { [K in keyof ProjectionMetrics]: number[] }
}

export interface StatsBuffer {
    value: Stats | null
    addProjectionMetrics: ((metrics: ProjectionMetrics) => void) | null
    /**
     * `countProjection(i)` counts one node (0), target delta (1) or
     * projection (2); `countProjection()` records the frame's counts.
     */
    countProjection?: (index?: number) => void
}

/**
 * Projection code reports here while `recordStats()` runs.
 */
export const statsBuffer: StatsBuffer = {
    value: null,
    addProjectionMetrics: null,
}

const stopStats = () => {
    const { value } = statsBuffer
    statsBuffer.value = statsBuffer.addProjectionMetrics = null
    statsBuffer.countProjection = undefined
    return value
}

/**
 * Starts recording performance stats. Returns a function that stops and
 * returns them. Throws (and stops) if already recording.
 */
export const recordStats = (): (() => Stats | null) => {
    if (statsBuffer.value) {
        stopStats()
        throw new Error("Stats are already being measured")
    }
    const layoutProjection: Stats["layoutProjection"] = {
        nodes: [],
        calculatedTargetDeltas: [],
        calculatedProjections: [],
    }
    const addProjectionMetrics = (metrics: ProjectionMetrics) => {
        for (const key in layoutProjection) {
            layoutProjection[key as keyof ProjectionMetrics].push(
                metrics[key as keyof ProjectionMetrics]
            )
        }
    }
    let counts = [0, 0, 0]
    statsBuffer.value = { layoutProjection }
    statsBuffer.addProjectionMetrics = addProjectionMetrics
    statsBuffer.countProjection = (index) => {
        if (index === undefined) {
            addProjectionMetrics({
                nodes: counts[0],
                calculatedTargetDeltas: counts[1],
                calculatedProjections: counts[2],
            })
            counts = [0, 0, 0]
        } else {
            counts[index]++
        }
    }
    return stopStats
}
