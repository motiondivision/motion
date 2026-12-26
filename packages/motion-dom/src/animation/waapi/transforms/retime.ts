import { BuiltState, isHeld, TransformMember } from "./TransformAnimation"

/**
 * If every animation of a transform group has been paused, played,
 * seeked or sped up together since its WAAPI animation was built, do
 * the same to it. Returns false if it needs rebuilding instead.
 */
export const retime = (
    tracks: Set<TransformMember>,
    built: Map<TransformMember, BuiltState>,
    native: Animation | undefined,
    /**
     * How long after it was last built to build it, while waiting.
     */
    buildAt: number | undefined,
    /**
     * When the WAAPI animation starts, relative to when the group was
     * built, and how long it runs.
     */
    nativeStart: number,
    nativeLength: number,
    /**
     * Build after a delay, or with none, only cancel the build that's
     * waiting.
     */
    sleep: (delay?: number) => void,
    now: number,
    isSeek: boolean
) => {
    let elapsed: number | undefined
    let rate = 0
    let last: TransformMember | undefined

    for (const track of tracks) {
        last = track
        const state = built.get(track)
        if (!state) return false

        const [builtTime, builtSpeed, wasHeld] = state
        const trackTime = track.at_(now)
        const trackHeld = isHeld(track)

        /**
         * With nothing on the compositor, a held animation is set
         * where it's held, so it can be seeked as often as needed.
         */
        if (wasHeld) {
            if (trackHeld && (trackTime === builtTime || !native)) continue
            return false
        }

        const trackElapsed = (trackTime - builtTime) / builtSpeed
        const trackRate = trackHeld ? 0 : track.speed / builtSpeed

        if (elapsed === undefined) {
            elapsed = trackElapsed
            rate = trackRate
        } else if (Math.abs(trackElapsed - elapsed) > 1 || trackRate !== rate) {
            return false
        }
    }

    /**
     * Waiting to build, the values hold where they start, so only
     * when to build changes. Held, there's nothing to build yet.
     */
    if (buildAt !== undefined) {
        if (elapsed === undefined || (isSeek && rate)) return false
        sleep()
        if (rate < 0) {
            /**
             * Played backwards from before it moves, it never does,
             * so it only finishes, once back at its start.
             */
            sleep(last!.at_(now) / -last!.speed + 16)
        } else if (rate) {
            const delay = (buildAt - elapsed) / rate
            if (delay < 1) return false
            sleep(delay)
        }
        return true
    }

    if (elapsed === undefined || !native) return true

    /**
     * Seeking to before it starts, or past its end, rebuilds. A seek
     * every frame then moves the group to the main thread.
     */
    const local = elapsed - nativeStart
    if ((local < 0 && (isSeek || nativeStart <= 0)) || local >= nativeLength) {
        return false
    }

    if (rate) {
        if (
            native.updatePlaybackRate &&
            native.playState === "running" &&
            Math.abs(Number(native.currentTime) - local) < 20
        ) {
            /**
             * Only the speed changed. Setting playbackRate and
             * startTime restarts a running compositor animation, which
             * can render the underlying value for a frame.
             */
            native.playbackRate !== rate && native.updatePlaybackRate(rate)
        } else {
            native.playbackRate !== rate && (native.playbackRate = rate)
            native.startTime = now - local / rate
        }
    } else {
        /**
         * Hold it without pause(), whose pending pause setting
         * currentTime would end at once, leaving WebKit holding its
         * ready time (see create()).
         */
        native.startTime = null
        native.currentTime = local
    }

    return true
}
