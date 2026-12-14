import { frame } from "../../frame/index"
import { addToScope, getActiveScope, runInScope } from "../../scope/current"
import { noop } from "../../utils/noop"
import { motionValue, type MotionValue } from "../../value/index"
import { accelerator } from "../accelerate"
import { animateMotionValue } from "../animate-motion-value"
import { startAccelerated } from "../animate/accelerated"
import { AnimateGroup } from "../animate/group"
import { renew } from "../controls/finished"
import type { JSAnimation } from "../JSAnimation"
import { flushKeyframeResolvers, requestKeyframes } from "../keyframes/resolver"
import type {
    AnimationSequence,
    SequenceTime as At,
    TimelineOptions as SequenceOptions,
} from "../types"
import {
    compile,
    max,
    resolveAt,
    toEntry,
    type Compiled,
    type Entry,
    type ValueTrack,
} from "./compile"

const matches = (entry: Entry, item: any) =>
    entry.item_ === item ||
    (typeof entry.item_ === "object" && entry.item_.name === item)

/**
 * The controls every hybrid `animate()` returns. A single animation plays
 * as a plain group of value animations until a timeline method changes it.
 * A timeline compiles its items into one animation per value, each as
 * long as the whole timeline, with keyframes at the times its segments
 * set. Those play together, on WAAPI where they can. A clock (a JS
 * animation over the timeline) runs only when callbacks, pauses,
 * `playTo()` or timeline events need one.
 *
 * Changes are batched: the timeline rebuilds once, in a microtask or when
 * it's next read, from the values each value had before the timeline
 * first animated it, and keeps its playhead.
 */
export class Timeline extends AnimateGroup {
    opts_: any
    scope_: any
    /** Undefined while it plays as a plain group. */
    items_?: Entry[]
    /** The segment a plain group plays, to become a timeline from. */
    src_?: any[]
    parent_?: Timeline
    dirty_?: unknown
    built_?: unknown
    stopped_?: unknown
    /** While set, the clock doesn't fire callbacks. */
    quiet_?: unknown
    total_ = 0
    labels_ = new Map<string, number>()
    /** [ms, callback, is a pause] */
    cbs_: [number, Function, unknown][] = []
    origins_ = new Map<MotionValue, any>()
    live_?: Map<MotionValue, ValueTrack>
    clock_?: JSAnimation
    /** The clock's time (ms) at its previous frame. */
    prev_?: number
    /** Where `playTo()` pauses (clock ms). */
    target_?: number
    att_?: any
    detach_?: any[]
    /** The time a seek set while values wait to start. */
    seekTo_?: number
    /** Values that start shortly before their first segment: [clock ms, start] */
    wait_: [number, (startTime?: number) => any][] = []

    constructor(opts: SequenceOptions = {}) {
        super()
        this.opts_ = opts
        this.scope_ = getActiveScope()
        this.onComplete_ = () =>
            ((this.speed < 0 && opts.onReverseComplete) || opts.onComplete)?.()
    }

    /** The transition every segment starts from. */
    d_() {
        const { reduceMotion, defaultTransition } = this.opts_
        return {
            ...this.scope_?.transition,
            ...(reduceMotion !== undefined && { reduceMotion }),
            ...defaultTransition,
        }
    }

    entries_() {
        return this.items_ || (this.items_ = [{ item_: this.src_ }])
    }

    edit_(edit: VoidFunction) {
        this.entries_()
        edit()
        this.mark_()
        return this
    }

    mark_(): void {
        this.dirty_ || queueMicrotask(() => this.flush_())
        this.dirty_ = true
        this.parent_?.mark_()
    }

    flush_() {
        this.dirty_ && this.build_()
    }

    build_() {
        this.dirty_ = false
        if (this.stopped_ || this.parent_) return
        accelerator.start_ || (accelerator.start_ = startAccelerated)
        this.quiet_ = true
        flushKeyframeResolvers()
        const isFirst = !this.built_ && !this.src_
        const opts = this.opts_
        let time = 0
        let speed = 1
        let isPlaying = opts.autoplay !== false
        if (!isFirst) {
            // Read after the delay, set from the start.
            time = super.get_("time") || 0
            time &&= time + (opts.delay || 0)
            speed = super.get_("speed") ?? 1
            isPlaying = /running|finished/.test(super.get_("state"))
        }
        // A plain group shows its values' starting values again.
        this.src_ && super.run_("cancel")
        this.src_ = undefined
        this.built_ = true
        this.detach_?.forEach((detach) => detach?.())

        const defaults = this.d_()
        const out: Compiled = {
            vals_: new Map(),
            labels_: new Map(),
            cbs_: [],
            end_: 0,
        }
        runInScope(this.scope_, () =>
            compile(this.items_!, defaults, out, { s: 0, e: 0 })
        )
        let natural = out.end_
        for (const c of out.cbs_) natural = max(natural, c[0])
        const total = (this.total_ = opts.duration ?? natural)
        const scale = natural ? total / natural : 1
        const labels = (this.labels_ = out.labels_)
        labels.forEach((t, name) => labels.set(name, t * scale))
        this.cbs_ = out.cbs_.map(([t, fn, p]) => [t * scale * 1000, fn, p])

        // Rebuilt (or not autoplaying), values start paused at the playhead.
        const autoplay = isFirst && isPlaying ? undefined : false
        const { repeat, repeatType, repeatDelay, delay } = opts
        const start = (
            key: string,
            value: MotionValue,
            keyframes: any[],
            transition: any,
            element?: any
        ) => {
            let controls: any
            value.start(
                (done) =>
                    (controls = animateMotionValue(
                        key,
                        value,
                        keyframes,
                        {
                            type: "keyframes",
                            duration: total,
                            repeat,
                            repeatType,
                            repeatDelay,
                            delay,
                            autoplay,
                            ...transition,
                        },
                        element
                    )(() => {
                        done()
                        this.childDone_()
                    }))
            )
            this.animations.push(controls)
            return controls
        }
        // Played from the start, later values start just before they move.
        const isLazy = autoplay === undefined && !this.att_
        const wait: Timeline["wait_"] = (this.wait_ = [])
        const now: VoidFunction[] = []
        const { origins_: origins } = this
        out.vals_.forEach(({ owner_, key_, pts_, t_ }, value) => {
            const from = (pts_[0][0] * scale - 0.2) * 1000
            pts_[0][0] > 0 && pts_.unshift([0, null, "linear"])
            const end = pts_[pts_.length - 1]
            /**
             * An easing per segment, then the last one again (which a
             * hold to the end uses).
             */
            const ease = pts_.slice(1).map((p) => p[2])
            end[0] < natural && pts_.push([natural, null, end[2]])
            ease.push(end[2])
            const element = owner_.current === undefined ? undefined : owner_
            // The value before the timeline first animated it.
            if (!origins.has(value)) {
                const origin = value.get()
                origin === undefined && element
                    ? // Read with the other keyframes, in the next frame.
                      requestKeyframes({
                          keyframes_: [null],
                          name_: key_,
                          value_: value,
                          element_: element,
                          done_: (k) => origins.set(value, k[0]),
                      })
                    : origins.set(value, origin)
            }
            const go = (startTime?: number) => {
                const keyframes = pts_.map((p) => p[1])
                keyframes[0] ??= origins.get(value)
                return start(
                    key_,
                    value,
                    keyframes,
                    {
                        ...t_,
                        times: pts_.map((p) => p[0] / (natural || 1)),
                        ease,
                        startTime,
                    },
                    element
                )
            }
            isLazy && from > 0 ? wait.push([from, go]) : now.push(go)
        })

        this.clock_?.stop()
        this.animations = []
        this.done_ = 0
        // The clock's value is the time in ms.
        const clock = (this.clock_ =
            wait.length ||
            this.cbs_.length ||
            opts.onUpdate ||
            opts.onRepeat ||
            this.target_ !== undefined ||
            !out.vals_.size
                ? start("", motionValue(0), [0, total * 1000], {
                      ease: "linear",
                      driver: defaults.driver,
                      onUpdate: this.tick_,
                  })
                : undefined)
        now.forEach((go) => go())

        // Values no longer animated go back to where they started.
        this.live_?.forEach((_, value) => {
            if (!out.vals_.has(value)) {
                value.stop()
                const origin = origins.get(value)
                origin === undefined || value.set(origin)
            }
        })
        this.live_ = out.vals_

        if (!isFirst) {
            super.set_("speed", speed)
            super.set_("time", time)
            isPlaying && renew(this)
        }
        if (autoplay === false) {
            // Played and paused, so paused values render their frame.
            super.run_("play")
            isPlaying || this.att_ || super.run_("pause")
        }
        this.prev_ = clock && (clock.current_ || (isPlaying ? -1 : 0))
        this.attachTimeline(this.att_)
        this.quiet_ = false
        this.childDone_()
    }

    /**
     * Each frame of the clock: callbacks, repeats and pauses crossed since
     * the previous frame, in the order of travel, then `onUpdate`.
     */
    tick_ = (v: number) => {
        const clock = this.clock_!
        const { delay_, duration_, current_: x1 } = clock
        const x0 = this.prev_!
        this.prev_ = x1
        this.wake_(x1 - delay_)
        if (this.quiet_) return
        const { repeat = 0, repeatDelay = 0, onRepeat, onUpdate } = this.opts_
        const span = duration_ + repeatDelay * 1000 || 1
        const isForward = x1 > x0
        const lo = Math.min(x0, x1) - delay_
        const hi = max(x0, x1) - delay_
        const events: [number, Function, unknown?][] = []
        const add = (p: number, fn: Function, pause?: unknown) =>
            (isForward ? lo < p && p <= hi : lo <= p && p < hi) &&
            events.push([p, fn, pause])
        const first = max(0, Math.floor(lo / span))
        const last = Math.min(repeat, hi / span, first + 1e4)
        for (let k = first; k <= last; k++) {
            for (const [t, fn, pause] of this.cbs_) add(k * span + t, fn, pause)
            k && onRepeat && isForward && add(k * span, onRepeat)
        }
        this.target_ === undefined || add(this.target_ - delay_, noop, 1)
        events.sort((a, b) => (isForward ? a[0] - b[0] : b[0] - a[0]))
        for (const [p, fn, pause] of events) {
            if (pause) {
                this.target_ = undefined
                this.time = (p + delay_) / 1000
                this.pause()
                return fn()
            }
            fn(isForward ? 1 : -1)
        }
        onUpdate?.(v / 1000)
    }

    /**
     * Starts the values waiting to start by clock time `at` (ms), in step
     * with the clock.
     */
    wake_(at = Infinity) {
        const clock = this.clock_
        if (this.wait_.length)
            this.wait_ = this.wait_.filter(([from, go]) => {
                if (!(from <= at) || this.stopped_) return true
                const controls = go(clock!.startTime!)
                clock!.state === "running" || controls.pause()
            })
    }

    /** Seconds for a time, label or label offset. */
    pos_(position: At) {
        this.flush_()
        const total = this.total_
        return (
            resolveAt(position, { s: 0, e: total }, this.labels_, total) +
            (this.opts_.delay || 0)
        )
    }

    get_(key: string) {
        this.flush_()
        return super.get_(key)
    }

    set_(key: string, value: any) {
        this.flush_()
        if (key === "time" && this.wait_.length) {
            // The seek shows in the next frame: waiting values start there.
            this.seekTo_ ?? frame.setup(this.seeked_)
            this.seekTo_ = value
        } else {
            this.seeked_()
            this.wake_()
        }
        super.set_(key, value)
        this.prev_ = this.clock_?.current_
    }

    /**
     * Starts the values a seek left waiting, at the time it set.
     */
    seeked_ = () => {
        const time = this.seekTo_
        if (time === undefined) return
        this.seekTo_ = undefined
        const { animations } = this
        const n = animations.length
        this.wake_()
        // Paused, they start at the clock's old start time.
        if (this.clock_!.state !== "running") {
            for (let i = n; i < animations.length; i++) {
                animations[i].time = time
            }
        }
    }

    max_(key: string) {
        this.flush_()
        return super.max_(key)
    }

    run_(method: string) {
        this.flush_()
        this.seeked_()
        method === "complete" && this.wake_()
        this.quiet_ = true
        super.run_(method)
        this.quiet_ = false
    }

    get finished(): Promise<any> {
        this.flush_()
        return super.finished
    }

    get duration() {
        this.flush_()
        return this.items_ ? this.total_ : super.duration
    }

    get progress() {
        return this.time / this.duration || 0
    }

    set progress(progress: number) {
        this.time = progress * this.duration
    }

    /**
     * Each value follows the timeline (natively where it can), including
     * values added later.
     */
    attachTimeline(attachment: any) {
        this.flush_()
        this.seeked_()
        this.att_ = attachment
        this.detach_ =
            attachment &&
            (this.wake_(), this.animations).map((a) =>
                a.attachTimeline?.(attachment)
            )
        return () => {
            this.detach_?.forEach((detach) => detach?.())
            this.att_ = this.detach_ = undefined
        }
    }

    play() {
        this.flush_()
        const clock = this.clock_
        if (clock && (clock.state === "finished" || !clock.current_)) {
            this.prev_ = this.speed < 0 ? clock.delay_ + clock.total_ + 1 : -1
        }
        super.play()
    }

    stop() {
        this.stopped_ = true
        super.stop()
    }

    add(item: any, at?: At) {
        if (item instanceof Timeline) {
            item.stop()
            item.parent_ = this
        }
        return this.edit_(() => this.items_!.push({ item_: item, at_: at }))
    }

    call(callback: (direction: 1 | -1) => void, at?: At) {
        return this.edit_(() => this.items_!.push({ item_: callback, at_: at }))
    }

    addPause(at?: At, callback: Function = () => {}) {
        return this.edit_(() =>
            this.items_!.push({ item_: callback, at_: at, pause_: true })
        )
    }

    move(item: any, at: At) {
        return this.edit_(() =>
            this.items_!.forEach((e) => matches(e, item) && (e.at_ = at))
        )
    }

    remove(item: any) {
        return this.edit_(
            () => (this.items_ = this.items_!.filter((e) => !matches(e, item)))
        )
    }

    clear() {
        return this.edit_(() => (this.items_ = []))
    }

    getLabelTime(name: string) {
        this.flush_()
        return this.labels_.get(name)
    }

    seek(position: At) {
        this.time = this.pos_(position)
        return this
    }

    playTo(position: At) {
        this.target_ = 0
        this.clock_ || (this.dirty_ = true)
        const target = (this.target_ = this.pos_(position) * 1000)
        const speed = Math.abs(this.speed)
        this.speed = target < this.clock_!.current_ ? -speed : speed
        this.play()
        return this
    }

    reverse() {
        this.speed = -this.speed
        this.play()
        return this
    }
}

/**
 * Plays a sequence as a timeline.
 */
export const animateSequence = (
    sequence: AnimationSequence,
    options?: SequenceOptions
): Timeline => {
    const timeline = new Timeline(options)
    timeline.items_ = sequence.map(toEntry)
    timeline.build_()
    addToScope(() => timeline.stop())
    return timeline
}
