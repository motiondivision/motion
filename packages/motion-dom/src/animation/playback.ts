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
    // complete() marks the animation finished one frame before its promise resolves.
    if (anim.state === "finished" && !anim.driver) anim.updateFinished()
    for (const track of anim.tracks) {
        if (track.isDone) {
            track.isDone = false
            anim.numDone--
            track.updateFinished()
        }
    }
}

function setTime(anim: MultiValueAnimation, ms: number, isSeek?: boolean) {
    revive(anim)

    anim.currentTime = ms
    const { driver, playbackSpeed } = anim

    if (driver) {
        if (anim.state === "paused" || !playbackSpeed) {
            anim.holdTime = ms
        } else {
            anim.holdTime = null
            anim.startTime = driver.now() - ms / playbackSpeed
        }
        driver.start(false)
    } else {
        anim.startTime = 0
        anim.state = "paused"
        anim.holdTime = ms
        anim.tick(ms)
    }

    natives(anim, (native, track) => {
        watch(native, track)
        native.currentTime = ms
        anim.holdTime === null && native.play()
    })
    isSeek && regroup(anim, true)
}

/**
 * The controls of a shared animation.
 */
const animationPlayback: ThisType<MultiValueAnimation> = {
    get duration() {
        this.numPending && flushKeyframeResolvers()
        return millisecondsToSeconds(this.calculatedDuration)
    },

    get iterationDuration() {
        this.numPending && flushKeyframeResolvers()
        let max = 0
        for (const { calculatedDuration, options } of this.tracks) {
            max = Math.max(max, calculatedDuration + (options.delay || 0))
        }
        return millisecondsToSeconds(max)
    },

    play() {
        if (this.isStopped) return
        if (this.state === "finished") revive(this)
        this.isCancelled = false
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
        if (this.isStopped || this.state === "finished") return
        if (this.state !== "running") {
            this.play()
        }

        this.state = "finished"
        this.holdTime = null
        this.js?.start()
        natives(this, (native) => native.finish())
    },

    cancel() {
        // Once finished, the final value is committed. Seeking still reverts it.
        if (this.state !== "finished" || this.driver) {
            this.isCancelling = this.isCancelled = true
            // Hold at zero so reverse playback can't finish while cancelling.
            this.holdTime = this.startTime = 0
            this.tick(0)
            teardown(this)
            fire(this, "onCancel")
            endValues(this)
            this.isCancelling = false
        }
        // A pseudo-element has no inline style to commit its final value to,
        // so its finished animation still holds it.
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
        this.isOffloaded && this.tick(time.now())
        return millisecondsToSeconds(this.currentTime)
    },

    set time(newTime: number) {
        setTime(this, secondsToMilliseconds(newTime), true)
    },

    get speed() {
        return this.playbackSpeed
    },

    set speed(newSpeed: number) {
        const driver = this.playbackSpeed !== newSpeed && this.driver
        if (driver) this.updateTime(driver.now())
        this.playbackSpeed = newSpeed
        if (driver) setTime(this, this.currentTime)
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
        this.unfollow ||= (this.driver?.stop(), timeline.observe(this))
    },
}

/**
 * The controls of one value. It has no clock of its own: a control of
 * one value controls the shared animation.
 */
const trackPlayback: ThisType<ValueTrack> = {
    observe() {
        const timeline = this.scrollTimeline
        this.scrollTimeline = undefined
        this.canAccelerate = false
        timeline && this.parent.follow(timeline)
    },

    get duration() {
        this.isReady || flushKeyframeResolvers()
        return millisecondsToSeconds(this.calculatedDuration)
    },

    get iterationDuration() {
        return this.duration + millisecondsToSeconds(this.options.delay || 0)
    },

    get time() {
        return this.parent.time
    },

    set time(newTime: number) {
        this.parent.time = newTime
    },

    play() {
        this.parent.play()
    },

    pause() {
        this.parent.pause()
    },

    cancel() {
        this.parent.cancel()
    },

    attachTimeline(timeline: TimelineWithFallback) {
        return this.parent.attachTimeline(timeline)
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
