import { time } from "../frameloop/sync-time"
import type { MotionValue } from "../value"
import { calcGeneratorVelocity } from "./generators/utils/velocity"
import { MultiValueAnimation, ValueTrack } from "./MultiValueAnimation"
import { generateTrack } from "./track"
import { supportTimelines } from "./animate/attach-timeline"
import { supportPlayback } from "./playback"
import {
    AnimationState,
    TimelineWithFallback,
    ValueAnimationOptions,
} from "./types"

/**
 * One value, animated from options that are already resolved, on an
 * animation of its own. It's a MultiValueAnimation of one value, which
 * is given to `onUpdate` rather than set on a motion value.
 */
export class JSAnimation<
    T extends number | string
> extends MultiValueAnimation {
    private track: ValueTrack<T>

    /**
     * Stands in for the motion value a track sets, and keeps the latest
     * value. It's marked as updated so the track isn't caught up when
     * stopped, which is done here.
     */
    private output = {
        latest: undefined as unknown as T,
        updatedAt: 0,
        set(latest: T) {
            this.latest = latest
        },
    }

    /**
     * The time in ms being sampled, which then is the clock's time.
     */
    private sampled?: number

    constructor(options: ValueAnimationOptions<T>) {
        supportPlayback()
        super(options.driver)

        const { autoplay, startTime, onUpdate } = options
        Object.assign(this.options, { autoplay, startTime })

        const track = (this.track = this.add_(
            options,
            this.output as unknown as MotionValue<T>,
            { transition_: { onUpdate }, base_: options } as any,
            () => {}
        ))
        track.init_()
        this.start()
    }

    /**
     * An inspector is given this animation, not its track.
     */
    onTrackReady_(track: ValueTrack) {
        super.onTrackReady_(track, this)
    }

    updateTime_(timestamp: number) {
        this.sampled === undefined
            ? super.updateTime_(timestamp)
            : (this.currentTime_ = this.sampled)
    }

    /**
     * The latest value, and whether its generator is done there.
     */
    tick(timestamp: number): AnimationState<T> {
        const { track, output } = this
        if (this.startTime === null) return track.generator.next(0)

        super.tick(timestamp)

        return {
            value: output.latest,
            done:
                this.state === "finished" ||
                generateTrack(track, this.currentTime_, false).done,
        }
    }

    finish() {
        super.finish()
        this.track.options.onComplete?.()
    }

    /**
     * Move to a time in ms, delay included, whatever the clock's time and
     * speed, and update the value.
     */
    sample(sampleTime: number): AnimationState<T> {
        this.startTime = 0
        this.sampled = sampleTime
        const state = this.tick(sampleTime)
        this.sampled = undefined
        return state
    }

    /**
     * Returns the generator's velocity at the current time in units/second.
     * Uses the analytical derivative when available (springs), avoiding
     * the MotionValue's frame-dependent velocity estimation.
     */
    getGeneratorVelocity(): number {
        return calcGeneratorVelocity(
            this.track.generator,
            this.currentTime_,
            this.track.options.velocity
        )
    }

    attachTimeline(timeline: TimelineWithFallback) {
        supportTimelines()
        return super.attachTimeline(timeline)
    }

    protected stopAnimation_() {
        const { motionValue } = this.track.options
        const now = (this.output.updatedAt = time.now())
        /**
         * Catch the value up to now, but measure its velocity from the
         * previous frame: marking it as updated now keeps the value's
         * previous-frame sample.
         */
        if (motionValue && motionValue.updatedAt !== now) {
            this.tick((motionValue.updatedAt = now))
        }
        super.stopAnimation_()
    }
}

// Legacy function support
export function animateValue<T extends number | string>(
    options: ValueAnimationOptions<T>
) {
    return new JSAnimation(options)
}
