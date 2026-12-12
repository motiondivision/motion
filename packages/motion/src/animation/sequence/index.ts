import { addToScope, getActiveScope, runInScope } from "../../scope/current"
import { noop } from "../../utils/noop"
import type { MotionValue } from "../../value/index"
import { accelerator } from "../accelerate"
import { animateMotionValue } from "../animate-motion-value"
import { startAccelerated } from "../animate/accelerated"
import { AnimateGroup } from "../animate/group"
import { renew } from "../controls/finished"
import { JSAnimation } from "../JSAnimation"
import { flushKeyframeResolvers, requestKeyframes } from "../keyframes/resolver"
import type { AnimationSequence, At, SequenceOptions } from "../types"
import {
    compile,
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
    quiet_?: unknown
    total_ = 0
    labels_ = new Map<string, number>()
    /** [ms, callback, is a pause] */
    cbs_: [number, Function, unknown][] = []
    origins_ = new Map<MotionValue, any>()
    live_?: Map<MotionValue, ValueTrack>
    clock_?: JSAnimation
    /** The clock's previous time (ms). */
    prev_?: number
    /** Where `playTo()` pauses (ms of active time). */
    target_?: number
    att_?: any
    detach_?: any[]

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
        return (this.items_ ||= [{ item_: this.src_ }])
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
        accelerator.start_ ||= startAccelerated
        this.quiet_ = true
        flushKeyframeResolvers()
        const isFirst = !this.built_ && !this.src_
        let time = 0
        let speed = 1
        let isPlaying = this.opts_.autoplay !== false
        if (!isFirst) {
            time = super.get_("time") || 0
            speed = super.get_("speed") ?? 1
            const state = super.get_("state")
            isPlaying = state === "running" || state === "finished"
        }
        // A plain group shows its values' starting values again.
        if (this.src_) super.run_("cancel")
        this.src_ = undefined
        this.built_ = true
        this.detach_?.forEach((detach) => detach?.())

        const opts = this.opts_
        const out: Compiled = {
            vals_: new Map(),
            labels_: new Map(),
            cbs_: [],
            end_: 0,
        }
        const pos = { s: 0, e: 0 }
        runInScope(this.scope_, () =>
            compile(this.items_!, this.d_(), out, pos)
        )
        let natural = out.end_
        for (const c of out.cbs_) natural = Math.max(natural, c[0])
        const total = (this.total_ = opts.duration ?? natural)
        const scale = natural ? total / natural : 1
        out.labels_.forEach((t, name) => out.labels_.set(name, t * scale))
        this.labels_ = out.labels_
        this.cbs_ = out.cbs_.map(([t, fn, p]) => [t * scale * 1000, fn, p])

        const {
            repeat,
            repeatType,
            repeatDelay = 0,
            delay = 0,
            onUpdate,
            onRepeat,
        } = opts
        // Rebuilt (or not autoplaying), values start paused at the playhead.
        const autoplay = isFirst && isPlaying ? undefined : false
        this.clock_?.stop()
        const clock = (this.clock_ =
            this.cbs_.length ||
            onUpdate ||
            onRepeat ||
            this.target_ !== undefined ||
            !out.vals_.size
                ? new JSAnimation({
                      keyframes: [0, total * 1000],
                      duration: total * 1000,
                      ease: "linear",
                      repeat,
                      repeatType,
                      repeatDelay: repeatDelay * 1000,
                      delay: delay * 1000,
                      autoplay,
                      driver: this.d_().driver,
                      onUpdate: this.tick_,
                      onComplete: this.childDone_,
                  })
                : undefined)
        this.animations = clock ? [clock] : []
        this.done_ = 0

        const { origins_: origins } = this
        out.vals_.forEach(({ owner_, key_, pts_, t_ }, value) => {
            pts_[0][0] > 0 && pts_.unshift([0, null, "linear"])
            pts_[pts_.length - 1][0] < natural &&
                pts_.push([natural, null, "linear"])
            const element = owner_.current === undefined ? undefined : owner_
            if (!origins.has(value)) {
                const origin = value.get()
                if (origin === undefined && element) {
                    // Read with the other keyframes, in the next frame.
                    requestKeyframes({
                        keyframes_: [null],
                        name_: key_,
                        value_: value,
                        element_: element,
                        done_: (k) => origins.set(value, k[0]),
                    })
                } else {
                    origins.set(value, origin)
                }
            }
            const keyframes = pts_.map((p) => p[1])
            keyframes[0] ??= origins.get(value)
            let controls: any
            value.start(
                (done) =>
                    (controls = animateMotionValue(
                        key_,
                        value,
                        keyframes,
                        {
                            ...t_,
                            type: "keyframes",
                            duration: total,
                            times: pts_.map((p) => p[0] / (natural || 1)),
                            ease: pts_.slice(1).map((p) => p[2]),
                            repeat,
                            repeatType,
                            repeatDelay,
                            delay,
                            autoplay,
                        },
                        element
                    )(() => {
                        done()
                        this.childDone_()
                    }))
            )
            this.animations.push(controls)
        })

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
        this.attach_()
        this.quiet_ = false
        this.childDone_()
    }

    /**
     * Each frame of the clock: callbacks and pauses crossed since the last
     * one, then `onUpdate`.
     */
    tick_ = (v: number) => {
        const x1 = this.clock_!.current_
        const x0 = this.prev_!
        this.prev_ = x1
        if (this.quiet_) return
        x0 !== x1 && this.cross_(x0, x1)
        this.opts_.onUpdate?.(v / 1000)
    }

    cross_(x0: number, x1: number) {
        const { delay_, duration_ } = this.clock_!
        const { repeat = 0, repeatType, repeatDelay = 0, onRepeat } = this.opts_
        const span = duration_ + repeatDelay * 1000 || 1
        const isForward = x1 > x0
        const lo = Math.min(x0, x1) - delay_
        const hi = Math.max(x0, x1) - delay_
        const events: [number, Function, number, unknown?][] = []
        const add = (
            p: number,
            fn: Function,
            direction: number,
            pause?: unknown
        ) =>
            (isForward ? lo < p && p <= hi : lo <= p && p < hi) &&
            events.push([p, fn, direction, pause])
        const first = Math.max(0, Math.floor(lo / span))
        const last = Math.min(repeat, hi / span, first + 1e4)
        for (let k = first; k <= last; k++) {
            const flip = k & 1 && repeatType && repeatType !== "loop"
            const start = k * span
            for (const [t, fn, pause] of this.cbs_) {
                add(
                    start + (flip ? duration_ - t : t),
                    fn,
                    flip ? -1 : 1,
                    pause
                )
            }
            k && onRepeat && isForward && add(start, onRepeat, 1)
        }
        this.target_ === undefined || add(this.target_, noop, 1, true)
        events.sort((a, b) => (isForward ? a[0] - b[0] : b[0] - a[0]))
        for (const [p, fn, direction, pause] of events) {
            if (pause) {
                this.target_ = undefined
                this.time = (p + delay_) / 1000
                this.pause()
                fn()
                return
            }
            fn(isForward ? direction : -direction)
        }
    }

    attach_() {
        const { att_ } = this
        this.detach_ =
            att_ && this.animations.map((a) => a.attachTimeline?.(att_))
    }

    /** Seconds within an iteration for a time, label or label offset. */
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
        super.set_(key, value)
        this.prev_ = this.clock_?.current_
    }

    max_(key: string) {
        this.flush_()
        return super.max_(key)
    }

    run_(method: string) {
        this.flush_()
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

    attachTimeline(attachment: any) {
        this.flush_()
        this.att_ = attachment
        this.attach_()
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
        return this.edit_(() => {
            if (item instanceof Timeline) {
                item.stop()
                item.parent_ = this
            }
            this.items_!.push({ item_: item, at_: at })
        })
    }

    call(callback: (direction: number) => void, at?: At) {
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
        const t = this.pos_(position) * 1000
        const clock = this.clock_!
        const { repeat = 0, repeatDelay = 0 } = this.opts_
        const span = clock.duration_ + repeatDelay * 1000 || 1
        const active = clock.current_
        const target = (this.target_ =
            Math.min(repeat, Math.floor((active - clock.delay_) / span)) *
                span +
            t -
            clock.delay_)
        const speed = Math.abs(this.speed)
        this.speed = target + clock.delay_ < active ? -speed : speed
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
