import { calculateRepeatDuration } from "./calc-repeat-duration"

/**
 * Map repeated keyframe times in seconds to offsets across the full
 * segment, including the delays between iterations.
 */
export function normalizeTimes(
    times: number[],
    repeat: number,
    repeatDelay = 0,
    duration = 1
): number {
    const total = calculateRepeatDuration(duration, repeat, repeatDelay)
    if (total) {
        for (let i = 0; i < times.length; i++) times[i] /= total
    }
    return total
}
