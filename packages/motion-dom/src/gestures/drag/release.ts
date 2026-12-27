import { MotionGlobalConfig, secondsToMilliseconds } from "motion-utils"
import { aimFor } from "../../animation/animate/aim-for"
import { FollowAnimation } from "../../animation/FollowAnimation"
import { inertia } from "../../animation/generators/inertia"
import { calcGeneratorDuration } from "../../animation/generators/utils/calc-duration"
import type { ValueAnimationOptions } from "../../animation/types"
import {
    isInspected,
    notifyAnimationStart,
} from "../../animation/utils/notify-inspector"
import { frame } from "../../frameloop/frame"
import { time } from "../../frameloop/sync-time"
import { readTransformValue } from "../../render/dom/parse-transform"
import { releaseAxis as releaseWithPlayback } from "./component"
import type { ReleaseAxis } from "./VisualElementDragControls"

/**
 * As in initTrack(), sample ahead to find where inertia first crosses a
 * boundary. This fixes the bounce's origin independently of frame rate.
 */
function dragInertia(options: ValueAnimationOptions<number>) {
    /**
     * As in canAnimate(), identical keyframes don't start inertia. Avoid
     * modifying the target of an axis that hasn't moved from its origin,
     * unless the origin is outside its limits.
     */
    const { keyframes, min = -Infinity, max = Infinity, modifyTarget } = options
    if (!keyframes[0] && !modifyTarget && min <= 0 && max >= 0) {
        const state = { done: true, value: 0 }
        return { calculatedDuration: 0, next: () => state }
    }

    const generator = inertia(options)
    const duration = calcGeneratorDuration(generator)

    return {
        calculatedDuration: duration,
        next(t: number) {
            const state = generator.next(t)
            if (duration !== Infinity) state.done = t >= duration
            return state
        },
    }
}

/**
 * Drag has already converted both axes to pixels. Inertia runs entirely on
 * the main thread, so it can use the same numeric driver as a follower.
 */
export const releaseAxis: ReleaseAxis = (
    axis,
    value,
    transition,
    element,
    target = 0
) => {
    /**
     * A value with resting points, like paginate()'s pages, lands on one.
     */
    const { destination } = value
    if (destination) {
        transition = aimFor(value, destination, target, transition)[1]
    }

    // The development inspector can pause, scrub and replay a release.
    if (process.env.NODE_ENV !== "production" && isInspected()) {
        return releaseWithPlayback(axis, value, transition, element, target)
    }

    return value.start((complete) => {
        const onUpdate = (latest: number) => {
            value.set(latest)
            transition.onUpdate?.(latest)
        }
        const onComplete = () => {
            complete()
            transition.onComplete?.()
        }

        if (
            MotionGlobalConfig.instantAnimations ||
            MotionGlobalConfig.skipAnimations ||
            element.shouldSkipAnimations ||
            transition.skipAnimations ||
            transition.duration === 0
        ) {
            frame.update(() => {
                onUpdate(destination ? destination(value.get()) : target)
                onComplete()
            })
            return
        }

        /**
         * A click can resume a snap without starting a drag. A CSS offset
         * from animate() may then still need converting to pixels.
         */
        const current = value.get()
        const origin =
            typeof current === "number"
                ? current
                : readTransformValue(element.current!, axis)
        const options = {
            ...transition,
            type: dragInertia,
            keyframes: [origin, 0],
            delay: secondsToMilliseconds(transition.delay || 0),
            onUpdate,
            onComplete,
            onStop() {
                // The handle can be stopped directly, outside value.stop().
                if (value.animation !== animation) return
                value.animation = undefined
                transition.onStop?.()

                /**
                 * As in leave(), catch up to the instant of the next press.
                 * Keep the previous frame as the baseline for velocity.
                 */
                const now = time.now()
                if (value.updatedAt !== now) {
                    value.updatedAt = now
                    const t =
                        Math.round(now - animation.startTime) - options.delay
                    onUpdate(t < 0 ? origin : animation.generator.next(t).value)
                }
            },
        }
        const animation = new FollowAnimation(options)
        notifyAnimationStart(animation, {
            ...options,
            name: axis,
            type: inertia,
            motionValue: value,
            element,
        })
        return animation
    })
}
