import { noop, type EasingFunction } from "motion-utils"
import type { MotionNode } from "../../node/MotionNode"
import type { TimelineWithFallback } from "../types"
import type { ValueTrack } from "../MultiValueAnimation"
import { motionValue, type AccelerateConfig } from "../../value"
import { frame } from "../../frameloop/frame"
import { supportsScrollTimeline } from "../../utils/supports/scroll-timeline"
import { flushKeyframeResolvers } from "../keyframes/KeyframesResolver"
import { MultiValueRef, startValueAnimation } from "../animate/multi-value"
import { attachTimeline } from "../animate/attach-timeline"
import { getTransformComposition } from "./transforms/TransformAnimation"

/**
 * Drop keyframes at the offset of the one before that hold its value,
 * like the ones useTransform pads a range's ends with, as a transform
 * animation's offsets only ever increase.
 */
export function removeHeldOffsets(
    keyframes: any[],
    times: number[],
    ease?: EasingFunction | EasingFunction[]
) {
    const isList = Array.isArray(ease)
    const k = [keyframes[0]]
    const t = [times[0]]
    const e: EasingFunction[] = []

    for (let i = 1; i < keyframes.length; i++) {
        if (times[i] === times[i - 1] && keyframes[i] === keyframes[i - 1]) {
            continue
        }
        k.push(keyframes[i])
        t.push(times[i])
        isList && e.push((ease as EasingFunction[])[i - 1])
    }

    return { keyframes: k, times: t, ease: isList ? e : ease }
}

/**
 * How many elements can follow a timeline on the compositor. Each is a
 * compositor animation the browser updates every frame. Past about this
 * many, they cost the main and compositor threads more than writing their
 * transforms from JS, so later ones are written from JS.
 */
export const scrollLayerBudget = 100

/**
 * The elements following a timeline on the compositor, with how many of
 * their transforms do.
 */
const scrollLayers = new Map<Element, number>()

/**
 * Play a transform of an element, like `y`, from an accelerate config, as
 * part of the element's transform animation, which the config's factory
 * links to a timeline. The browser then runs it with the element's other
 * transforms on the compositor. The animation feature carries it, as
 * that already carries the animation engine it plays on.
 */
export function bindAccelerateTransform(
    element: HTMLElement,
    name: string,
    config: AccelerateConfig,
    node: MotionNode,
    onDemote: VoidFunction
): VoidFunction | undefined {
    const count = scrollLayers.get(element) || 0
    if (!count && scrollLayers.size >= scrollLayerBudget) return

    const { keyframes, times, ease } = removeHeldOffsets(
        config.keyframes,
        config.times,
        config.ease
    )

    /**
     * A value that never moves has nothing to play, and its animation
     * would never tell it if it's moved to the main thread.
     */
    if (keyframes.every((k) => k === keyframes[0])) return

    /**
     * A transform animation's offsets only ever increase, so one from a
     * reversed or overreaching range is written from JS.
     */
    if (times.some((t, i) => i && t <= times[i - 1])) return

    /**
     * A value of its own, so the one the element was given keeps what
     * it's set to from JS.
     */
    const value = motionValue(keyframes[0], { owner: node })
    const ref: MultiValueRef = {}
    value.run(
        startValueAnimation(
            ref,
            name,
            value,
            keyframes,
            { duration: config.duration, ease, times },
            getTransformComposition,
            node,
            true
        )
    )
    /**
     * Skipped animations, as with skipAnimations, set the value instead.
     */
    const animation = ref.animation
    if (!animation) return
    animation.start()
    scrollLayers.set(element, count + 1)
    const track = value.animation as ValueTrack

    /**
     * On the compositor the value isn't set each frame. If it is, the
     * animation has moved to the main thread, where the element's own
     * value, which JS keeps following the timeline, is written instead.
     */
    const demote = () => {
        stopListening()
        frame.postRender(onDemote)
    }
    const stopListening = value.on("change", demote)

    /**
     * Only a native timeline runs it on the compositor. On any other, or
     * if it can't run there, the element's own value is written from JS
     * from the start, so this needs none of the playback controls that
     * follow a timeline from JS.
     */
    const cleanup = config.factory({
        attachTimeline(timeline: TimelineWithFallback) {
            animation.numPending && flushKeyframeResolvers()
            return timeline.timeline &&
                supportsScrollTimeline() &&
                track.canAccelerate
                ? attachTimeline(animation, timeline)
                : (demote(), noop)
        },
    } as any)

    let isStopped = false
    return () => {
        if (isStopped) return
        isStopped = true
        stopListening()
        cleanup()
        track.stop()
        const remaining = scrollLayers.get(element)! - 1
        remaining
            ? scrollLayers.set(element, remaining)
            : scrollLayers.delete(element)
    }
}
