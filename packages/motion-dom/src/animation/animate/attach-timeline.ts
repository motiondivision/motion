import { supportsScrollTimeline } from "../../utils/supports/scroll-timeline"
import { flushKeyframeResolvers } from "../keyframes/KeyframesResolver"
import {
    MultiValueAnimation,
    timelineSupport,
    watch,
} from "../MultiValueAnimation"
import { initTrack } from "../track"
import { TimelineWithFallback } from "../types"
import { forgetLayer } from "../waapi/transforms/groups"
import {
    groupSupport,
    type FitTimeline,
} from "../waapi/transforms/TransformAnimation"

/**
 * Each animation runs from its start to its end over the timeline, as one
 * followed from JS does. Its delay holds the first keyframe for its share.
 * There's no room for repeats.
 */
const fitTimeline: FitTimeline = (
    { options: { delay, repeat }, totalDuration_: totalDuration },
    native
) => {
    native[0] = native[1] = 0
    native[4] = 1
    if (delay) {
        const share = totalDuration / (delay + totalDuration)
        native[5] = [0, ...native[5].map((o) => 1 - share + o * share)]
        native[6] = [native[6][0], ...native[6]]
        native[7].unshift("linear")
    }
    return !repeat
}

const scrollGroup: typeof groupSupport.scroll = (
    group,
    { timeline, onAttach },
    compose,
    create
) => {
    const composed = compose(fitTimeline)
    if (!composed) return

    const { 5: offset, 6: props, 7: easing } = composed
    const animation = create(
        { ...props, offset, easing } as PropertyIndexedKeyframes,
        { duration: 1000, fill: "both" }
    )
    animation.timeline = timeline as AnimationTimeline
    onAttach ? onAttach(animation) : animation.play()
    group.isScrolling_ = true
    group.scrollTime_ = (track) => {
        const progress =
            track.scrollTimeline_ &&
            animation.effect?.getComputedTiming().progress
        return progress && progress * track.iterationDuration * 1000
    }

    /**
     * If it was held before it joined its timeline, the end of that
     * hold has nothing to return.
     */
    forgetLayer(group)
}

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

    for (const track of animation.tracks) {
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
        if (track.composition) {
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
    groupSupport.scroll = scrollGroup
}
