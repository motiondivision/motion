import { millisecondsToSeconds, secondsToMilliseconds } from "motion-utils"
import { time } from "../frameloop/sync-time"
import { flushKeyframeResolvers } from "./keyframes/KeyframesResolver"
import {
    endValues,
    fire,
    hold,
    leaveGroups,
    MultiValueAnimation,
    natives,
    regroup,
    run,
    syncNative,
    teardown,
    timelineSupport,
    ValueTrack,
    watch,
} from "./MultiValueAnimation"
import type { TimelineWithFallback } from "./types"
import { retime } from "./waapi/transforms/retime"
import { groupSupport } from "./waapi/transforms/TransformAnimation"

/**
 * Revive values that finished, as a group of animations does when
 * it's played or seeked again.
 */
function revive(anim: MultiValueAnimation) {
    for (const track of anim.tracks_) {
        if (track.isDone_) {
            track.isDone_ = false
            anim.numDone_--
            track.updateFinished_()
        }
    }
}

function setTime(anim: MultiValueAnimation, ms: number, isSeek?: boolean) {
    revive(anim)

    /**
     * Seeking out of "finished" leaves the animation paused, so play()
     * won't renew finished. Renew it here.
     */
    if (anim.state === "finished") anim.updateFinished_()

    anim.currentTime_ = ms
    const { driver_: driver, playbackSpeed_: playbackSpeed } = anim

    if (driver) {
        if (
            anim.startTime === null ||
            anim.holdTime_ !== null ||
            !playbackSpeed
        ) {
            anim.holdTime_ = ms
        } else {
            anim.startTime = driver.now() - ms / playbackSpeed
        }
        driver.start(false)
    } else {
        anim.startTime = 0
        anim.state = "paused"
        anim.holdTime_ = ms
        anim.tick(ms)
    }

    natives(anim, (native, track) => {
        watch(native, track)
        native.currentTime = ms
        anim.holdTime_ === null && native.play()
    })
    isSeek && regroup(anim, true)
}

/**
 * The controls of a shared animation.
 */
const animationPlayback: ThisType<MultiValueAnimation> = {
    get duration() {
        this.numPending_ && flushKeyframeResolvers()
        return millisecondsToSeconds(this.calculatedDuration_)
    },

    get iterationDuration() {
        this.numPending_ && flushKeyframeResolvers()
        let max = 0
        for (const { calculatedDuration_: calculatedDuration, options } of this
            .tracks_) {
            max = Math.max(max, calculatedDuration + (options.delay || 0))
        }
        return millisecondsToSeconds(max)
    },

    play() {
        if (this.isStopped_) return
        if (this.state === "finished") revive(this)
        this.isCancelled_ = false
        run(this)
        natives(this, (native, track) => {
            watch(native, track)
            native.play()
        })
        regroup(this, false, true)
    },

    pause() {
        hold(this)
        natives(this, (native) => syncNative(this, native))
        regroup(this)
    },

    complete() {
        if (this.state !== "running") {
            this.play()
        }

        this.state = "finished"
        this.holdTime_ = null
        this.js_?.start()
        natives(this, (native) => native.finish())
    },

    cancel() {
        this.isCancelling_ = this.isCancelled_ = true
        this.holdTime_ = null
        this.startTime = 0
        this.tick(0)
        teardown(this)
        fire(this, "onCancel")
        endValues(this)
        this.isCancelling_ = false
        natives(
            this,
            (native) => {
                watch(native)
                native.cancel()
            },
            true
        )
        leaveGroups(this)
    },

    get time() {
        this.isOffloaded_ && this.tick(time.now())
        return millisecondsToSeconds(this.currentTime_)
    },

    set time(newTime: number) {
        setTime(this, secondsToMilliseconds(newTime), true)
    },

    get speed() {
        return this.playbackSpeed_
    },

    set speed(newSpeed: number) {
        const hasChanged = this.playbackSpeed_ !== newSpeed && this.driver_
        if (hasChanged) this.updateTime_(time.now())
        this.playbackSpeed_ = newSpeed
        if (hasChanged) setTime(this, this.currentTime_)
        natives(this, (native) => (native.playbackRate = newSpeed))
        regroup(this)
    },

    /**
     * Follow a timeline. The work is done by what `timelineSupport` holds,
     * which the code that makes animations to attach sets, so that
     * animations that are never attached don't carry it.
     */
    attachTimeline(timeline: TimelineWithFallback): VoidFunction {
        return timelineSupport.attach!(this, timeline)
    },

    follow(timeline: TimelineWithFallback) {
        this.unfollow_ ||= (this.driver_?.stop(), timeline.observe(this))
    },
}

/**
 * The controls of one value. It has no clock of its own: a control of
 * one value controls the shared animation.
 */
const trackPlayback: ThisType<ValueTrack> = {
    observe() {
        const timeline = this.scrollTimeline_
        this.scrollTimeline_ = undefined
        this.canAccelerate_ = false
        timeline && this.parent_.follow(timeline)
    },

    get duration() {
        this.isReady_ || flushKeyframeResolvers()
        return millisecondsToSeconds(this.calculatedDuration_)
    },

    get iterationDuration() {
        return this.duration + millisecondsToSeconds(this.options.delay || 0)
    },

    get time() {
        return this.parent_.time
    },

    set time(newTime: number) {
        this.parent_.time = newTime
    },

    play() {
        this.parent_.play()
    },

    pause() {
        this.parent_.pause()
    },

    cancel() {
        this.parent_.cancel()
    },

    attachTimeline(timeline: TimelineWithFallback) {
        return this.parent_.attachTimeline(timeline)
    },
}

const install = (target: object, controls: object) => {
    const descriptors = Object.getOwnPropertyDescriptors(controls)
    for (const key in descriptors) descriptors[key].enumerable = false
    Object.defineProperties(target, descriptors)
}

let isSupported: boolean | undefined

/**
 * Give shared animations their playback controls. Called by the code
 * that hands an animation's controls to its caller, before it does, so
 * that the animations of bundles with no such code don't carry them.
 */
export const supportPlayback = () => {
    if (isSupported) return
    isSupported = true
    install(MultiValueAnimation.prototype, animationPlayback)
    install(ValueTrack.prototype, trackPlayback)
    groupSupport.retime = retime
}
