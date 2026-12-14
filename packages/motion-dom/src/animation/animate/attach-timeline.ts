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
    animation.numPending_ && flushKeyframeResolvers()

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

    for (const track of animation.tracks_) {
        const { options } = track
        if (track.isStopped_) continue

        /**
         * A `transform` held on the main thread while too many elements
         * repaint joins a native timeline on the compositor.
         */
        isNative && track.schedule_()
        const { native_: native } = track
        if (track.plan_.base_.allowFlatten) {
            native
                ? native.effect?.updateTiming({ easing: "linear" })
                : ((options.type = "keyframes" as any),
                  (options.ease = "linear"),
                  /**
                   * Not that of a spring made into an easing.
                   */
                  (options.duration = track.plan_.base_.duration),
                  track.isReady_ && initTrack(track))
        }
        if (native && isNative) {
            watch(native)
            track.isScrolling_ = true
            native.timeline = timeline.timeline as any
            timeline.onAttach?.(native)
        }

        /**
         * Transforms follow a native timeline on the compositor too.
         */
        if (track.isTransform_) {
            isNative && track.canAccelerate_
                ? (track.scrollTimeline_ = timeline)
                : track.observe()
            track.group_?.schedule_(true)
        }

        if (!track.isScrolling_ && !track.scrollTimeline_) needsFollow = true
    }

    /**
     * Only values off the native timeline follow it from JS.
     */
    needsFollow && animation.follow(timeline)
    return () => animation.unfollow_?.()
}

/**
 * Let shared animations follow a timeline. Called by the code that attaches
 * one, as it does, so the animations of bundles without it don't carry
 * the code.
 */
export const supportTimelines = () => {
    timelineSupport.attach = attachTimeline
}
