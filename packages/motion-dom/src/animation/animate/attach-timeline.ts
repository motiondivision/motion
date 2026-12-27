import { supportsScrollTimeline } from "../../utils/supports/scroll-timeline"
import { flushKeyframeResolvers } from "../keyframes/KeyframesResolver"
import {
    MultiValueAnimation,
    timelineSupport,
    watch,
} from "../MultiValueAnimation"
import { initTrack } from "../track"
import { TimelineWithFallback } from "../types"

/**
 * Make a shared animation follow a timeline.
 */
function attachTimeline(
    animation: MultiValueAnimation,
    timeline: TimelineWithFallback
): VoidFunction {
    animation.numPending && flushKeyframeResolvers()

    /**
     * WAAPI values follow a native scroll timeline. Without one, they
     * follow it from JS, like the rest.
     */
    const isNative = timeline.timeline && supportsScrollTimeline()

    /**
     * WAAPI values follow a native scroll timeline. Without one, they,
     * and the rest, follow it on the shared clock. An easing that was
     * only a default is made linear, as a JSAnimation's is.
     */
    let needsFollow = false
    const tracks = animation.tracks.filter((track) => !track.isStopped)

    for (const track of tracks) {
        const { options } = track

        /**
         * A `transform` held on the main thread while too many elements
         * repaint joins a native timeline on the compositor.
         */
        isNative && track.schedule()
        const { native } = track
        if (track.plan.base.allowFlatten) {
            native
                ? native.effect?.updateTiming({ easing: "linear" })
                : ((options.type = "keyframes" as any),
                  (options.ease = "linear"),
                  /**
                   * Not that of a spring made into an easing.
                   */
                  (options.duration = track.plan.base.duration),
                  track.isReady && initTrack(track))
        }
    }

    /**
     * The timeline spans the whole animation, delays and repeats included,
     * so a stagger keeps its timing. Measured once, as every value reads it.
     */
    let span = 0
    for (const { options, totalDuration } of tracks) {
        span = Math.max(span, (options.delay || 0) + totalDuration)
    }
    animation.scrollSpan = span < Infinity ? span : undefined

    for (const track of tracks) {
        const { native } = track
        if (native && isNative) {
            /**
             * Each value is held at its end for the rest of the timeline.
             */
            const effect = native.effect!
            const timing = effect.getComputedTiming()
            const endDelay =
                span - Number(timing.endTime) + (timing.endDelay || 0)
            endDelay > 0 &&
                endDelay < Infinity &&
                effect.updateTiming({ endDelay })
            watch(native)
            track.isScrolling = true
            native.timeline = timeline.timeline as any
            timeline.onAttach?.(native)
        }

        /**
         * Transforms follow a native timeline on the compositor too.
         */
        if (track.composition) {
            isNative && track.canAccelerate
                ? (track.scrollTimeline = timeline)
                : track.observe()
            track.group?.schedule(true)
        }

        if (!track.isScrolling && !track.scrollTimeline) needsFollow = true
    }

    /**
     * Only values off the native timeline follow it from JS.
     */
    needsFollow && animation.follow(timeline)
    return () => {
        animation.scrollSpan = undefined
        animation.unfollow?.()
    }
}

/**
 * Let shared animations follow a timeline. Called by the code that attaches
 * one, as it does, so the animations of bundles without it don't carry
 * the code.
 */
export const supportTimelines = () => {
    timelineSupport.attach = attachTimeline
}
