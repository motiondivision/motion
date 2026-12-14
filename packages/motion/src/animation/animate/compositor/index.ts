import { MotionGlobalConfig } from "../../../config"
import { cancelFrame, frame, frameData } from "../../../frame/index"
import { time } from "../../../frame/time"
import type { FrameData } from "../../../frame/types"
import { formatValue } from "../../../render/build/units"
import { isTransformKey, readWritable, RenderNode } from "../../../render/node"
import { transformDefault } from "../../../render/read"
import { visualElementStore } from "../../../render/store"
import {
    transformFnNames as fnNames,
    transformPropOrder,
} from "../../../render/transform-props"
import {
    generateLinearEasing,
    mapEasingToNativeEasing,
    supportsLinearEasing,
} from "../../../easing/native"
import { keyframes as tween } from "../../../generators/keyframes"
import { spring } from "../../../generators/spring"
import { noop } from "../../../utils/noop"
import { getGenerator, JSAnimation, setValue } from "../../JSAnimation"
import type { Driver, ValueAnimationOptions } from "../../types"
import type { TimelineAttachment } from "../../waapi/wrapper"

/**
 * The independent transforms of one element: while every one of its
 * animations can run on the compositor, they play as ONE WAAPI `transform`
 * animation, sampled from each value's own timeline. Otherwise (a value
 * that can't, values written from outside every frame, seeking) they all
 * tick on the frame loop. Either way each value keeps its timeline, so
 * moving between the two neither jumps nor stalls.
 */
interface Compositor {
    join_(track: Track, isPlay?: boolean): void
    leave_(track: Track): void
    change_(track: Track, isSeek?: boolean): void
    own_: Set<string>
    node_: RenderNode
}

const compositors = /* @__PURE__ */ new WeakMap<Element, Compositor>()

/**
 * Tracks never start the frame loop themselves: their compositor ticks
 * them when they play on the main thread.
 */
const idleDriver: Driver = () => ({ start: noop, stop: noop, now: time.now })

/**
 * Compositors waiting to rebuild, all at once in one microtask (or in
 * the render step of a frame that runs).
 */
let rebuilds: VoidFunction[] = []

const rebuildAll = () => {
    const list = rebuilds
    rebuilds = []
    for (let i = 0; i < list.length; i++) list[i]()
}

/**
 * One transform function, or nothing for an unset value.
 */
const fn = (key: string, v: any) =>
    v === undefined ? "" : `${fnNames[key] || key}(${formatValue(key, v)}) `

/**
 * Wall time (on the `time.now()` clock) at which a running track ends.
 */
const endOf = (t: Track) =>
    t.hold_ !== null || !t.speed_
        ? Infinity
        : t.startTime! + (t.speed_ > 0 ? (t.delay_ + t.total_) / t.speed_ : 0)

/**
 * Generator curves (as linear() easings of 0-1 progress), by the options
 * that shape them, so identical springs on many elements sample once.
 */
const curves = /* @__PURE__ */ new Map<string, string>()

const isNumber = (v: unknown) => typeof v === "number"

/**
 * How a running track plays as WAAPI keyframe timing without sampling it:
 * a key (equal for tracks that can share one WAAPI animation) and the
 * easing, or undefined when WAAPI can't express it.
 */
const nativeOf = (t: Track): [string, string | string[]] | undefined => {
    const o: any = t.options_
    const { keyframes, type, times, repeat = 0, repeatType } = o
    const factory = getGenerator(type)
    if (
        t.speed_ < 0 ||
        o.repeatDelay ||
        t.mapOutput_ ||
        !keyframes.every(isNumber)
    ) {
        return
    }
    let ease: any
    if (factory === tween) {
        ease = o.ease || "easeInOut"
        if (
            !supportsLinearEasing() &&
            [].concat(ease).some((e) => typeof e === "function")
        ) {
            return
        }
        ease = mapEasingToNativeEasing(ease, t.duration_)
        // One easing eases each segment, as on the main thread.
        if (keyframes.length > 2 && !Array.isArray(ease)) {
            ease = keyframes.slice(1).fill(ease)
        }
    } else {
        const [from, to] = keyframes
        if (keyframes.length !== 2 || from === to || !supportsLinearEasing())
            return
        const key =
            typeof type === "function" && factory !== spring
                ? ""
                : [
                      from,
                      to,
                      o.velocity,
                      o.stiffness,
                      o.damping,
                      o.mass,
                      o.bounce,
                      o.visualDuration,
                      o.duration,
                      o.restSpeed,
                      o.restDelta,
                  ].join()
        ease = key && curves.get(key)
        if (!ease) {
            const d = t.duration_
            const g = t.generator_
            ease = generateLinearEasing(
                (p) => (g.next(d * p).value - from) / (to - from),
                d,
                30
            )
            if (key) {
                curves.size > 50 && curves.clear()
                curves.set(key, ease)
            }
        }
    }
    return [
        [
            t.startTime,
            t.delay_,
            t.duration_,
            t.speed_,
            repeat,
            repeatType,
            keyframes.length,
            times,
        ].join(" "),
        ease,
    ]
}

/**
 * One value's animation as part of an element's transform.
 */
export class Track extends JSAnimation {
    comp_!: Compositor
    key_!: string
    /** Can't run on the compositor. */
    sync_?: unknown
    sampling_?: boolean
    speeding_?: boolean
    /** The native scroll timeline it plays on, through its compositor. */
    scroll_?: TimelineAttachment
    unobserve_?: VoidFunction

    constructor(
        options: ValueAnimationOptions,
        comp: Compositor,
        sync?: unknown
    ) {
        const { onUpdate, value_ } = options
        let self: Track
        super({
            ...options,
            driver: idleDriver,
            value_: undefined,
            onUpdate: (v: any) => {
                if (!self.sampling_) {
                    self.comp_.own_.add(self.key_)
                    setValue(value_, v)
                    onUpdate?.(v)
                }
            },
        })
        self = this
        this.comp_ = comp
        this.key_ = options.name!
        this.sync_ = sync
        comp.join_(this)
    }

    /**
     * The value at animation time `t` (ms, delay included), without
     * rendering it.
     */
    at_(t: number) {
        const current = this.current_
        this.sampling_ = true
        const v = this.tick_(t, true).value
        this.sampling_ = false
        this.current_ = current
        return v
    }

    /**
     * On a native scroll timeline, it holds while the WAAPI animation
     * plays it with the other tracks; its time is where that has got to.
     */
    attachTimeline(timeline: TimelineAttachment) {
        // A native timeline is only made where the browser supports it.
        if (timeline.timeline && !this.sync_) {
            this.scroll_ = timeline
            timeline = {
                observe: () => (this.pause(), () => this.unobserve_?.()),
            }
        }
        return super.attachTimeline(timeline)
    }

    /** Follows its scroll timeline from JS instead. */
    follow_() {
        const timeline = this.scroll_
        if (timeline) {
            this.unobserve_ = timeline.observe(this)
            this.scroll_ = undefined
        }
    }

    time_() {
        const p =
            this.scroll_ &&
            this.comp_.node_.waapi_?.effect?.getComputedTiming().progress
        return p != null ? p * (this.delay_ + this.duration_) : super.time_()
    }

    /** Animation time at wall time `w`. */
    local_(w: number) {
        return this.hold_ ?? (w - this.startTime!) * this.speed_
    }

    liveValue() {
        return this.at_(this.time_())
    }

    play() {
        super.play()
        this.stopped_ || this.comp_?.join_(this, true)
    }

    pause() {
        super.pause()
        this.comp_?.change_(this)
    }

    /** The element got an onUpdate: its compositor decides again. */
    toMainThread_() {
        this.comp_.change_(this)
    }

    teardown_() {
        super.teardown_()
        this.comp_?.leave_(this)
    }

    /**
     * Ends where it is now, leaving the value with the velocity it had
     * (it isn't set every frame while on the compositor).
     */
    stop() {
        if (this.stopped_) return
        const t = this.time_()
        const prev = this.at_(t - 10)
        super.stop()
        const value = this.options_.motionValue
        typeof prev === "number" &&
            value?.setWithVelocity(prev, value.get(), 10)
    }

    /** A finished animation keeps its end state. */
    cancel() {
        this.state === "finished" || super.cancel()
    }

    /**
     * Seconds since the delay ended. Set, it counts from the start, as
     * WAAPI's currentTime does.
     */
    get time() {
        return Math.max(0, this.time_() - this.delay_) / 1000
    }

    set time(seconds: number) {
        this.seek_(seconds)
        this.state === "finished"
            ? this.tick_(this.hold_!, true)
            : this.comp_.change_(this, !this.speeding_)
    }

    get speed() {
        return this.speed_
    }

    set speed(speed: number) {
        this.speeding_ = true
        this.setSpeed_(speed)
        this.speeding_ = false
        this.comp_.change_(this)
    }

    get iterationDuration() {
        return (this.delay_ + this.duration_) / 1000
    }
}

/**
 * The compositor of an element's transform, if Motion renders the element.
 */
export const getCompositor = (element: HTMLElement): Compositor | undefined => {
    const entry: any = visualElementStore.get(element)
    const node: RenderNode | undefined = entry?.node_ || entry
    const found: any = compositors.get(element)
    if (!node || found?.node_ === node) return found

    const tracks = new Set<Track>()
    const own = new Set<string>()
    let animation: Animation | undefined
    let isScheduled: unknown
    let isTicking: unknown
    /** Values are written from outside every frame: main thread. */
    let isBusy: unknown
    /** Seeked: main thread until played. */
    let isSeeked: unknown
    /** Measured by projection: main thread until a new animation joins. */
    let isMeasured: unknown
    let lastExternal = -Infinity
    /**
     * The tracks the WAAPI animation was built from while they played,
     * and their speeds.
     */
    let built: Track[] = []
    let speeds: number[] = []
    let builtAt = 0
    /** The WAAPI animation's playback rate. */
    let rate = 1
    /** Rebuilds once the delay of tracks that wait for it ends. */
    let timer: ReturnType<typeof setTimeout> | undefined
    /** Paused with every track: when, and where each track held. */
    let heldAt: number | undefined
    let holds: number[] = []

    /**
     * Rebuilt once after changes: in this frame's render step if a frame
     * runs (so it shows in this frame), else in a microtask.
     */
    const run = () => isScheduled && rebuild()
    const schedule = () => {
        if (!isScheduled) {
            isScheduled = true
            rebuilds.push(run) === 1 && queueMicrotask(rebuildAll)
            frameData.isProcessing && frame.render(rebuildAll, false, true)
        }
    }

    const tick = ({ timestamp }: FrameData) =>
        tracks.forEach((t) => t.tick_(timestamp))

    const release = () => {
        if (animation) {
            animation.onfinish = animation.oncancel = null
            animation.cancel()
            animation = node.waapi_ = undefined
        }
    }

    /**
     * Hands over to the main thread: the element's style shows where the
     * values are now before the WAAPI animation goes.
     */
    const handOver = (now: number) => {
        if (animation) {
            tracks.forEach((t) => {
                t.tick_(now)
                /**
                 * The value wasn't set every frame: it gets the velocity
                 * it has now.
                 */
                const value = t.options_.motionValue
                const v = value?.get()
                typeof v === "number" &&
                    value!.setWithVelocity(t.at_(t.local_(now) - 10), v, 10)
            })
            node.render_()
            release()
        }
    }

    /**
     * The transform at wall time `w`, or with every running track at its
     * keyframe `i`, or as `at` gives them. `parts` are the tracks and the
     * other values' functions in transform order.
     */
    const sample = (
        parts: (Track | string)[],
        w: number,
        i = -1,
        at?: (t: Track) => any
    ) => {
        let transform = ""
        for (let j = 0; j < parts.length; j++) {
            const t = parts[j]
            transform +=
                typeof t === "string"
                    ? t
                    : fn(
                          t.key_,
                          at
                              ? at(t)
                              : i < 0 ||
                                ((t.hold_ !== null || !t.speed_) && !t.scroll_)
                              ? t.at_(t.local_(w))
                              : t.options_.keyframes[i]
                      )
        }
        return transform || "none"
    }

    const rebuild = () => {
        const now = time.now()
        tracks.forEach((t) => {
            // Played backwards from beyond its end, it starts at the end.
            if (t.speed_ < 0 && t.hold_ === null) {
                t.startTime = Math.min(
                    t.startTime!,
                    now - (t.delay_ + t.total_) / t.speed_
                )
            }
            endOf(t) <= now && t.tick_(now)
        })
        isScheduled = false
        clearTimeout(timer)

        if (!tracks.size) {
            isBusy = isSeeked = false
            if (isTicking) cancelFrame(tick)
            isTicking = false
            handOver(now)
            return
        }

        /**
         * Every track paused, or played on from where it paused: the WAAPI
         * animation pauses and plays with them rather than being rebuilt.
         */
        const list = [...tracks]
        if (
            animation &&
            !isBusy &&
            !isSeeked &&
            list.length === built.length &&
            list.every((t, i) => t === built[i] && t.speed_ === speeds[i])
        ) {
            if (list.every((t) => t.hold_ !== null)) {
                if (heldAt === undefined) {
                    heldAt = now
                    holds = list.map((t) => t.hold_!)
                    animation.pause()
                    animation.currentTime = (now - builtAt) * rate
                    // The element's style shows where they paused.
                    list.forEach((t) => t.tick_(t.hold_!, true))
                }
                return
            }
            if (
                heldAt !== undefined &&
                list.every((t, i) => Math.abs(t.local_(now) - holds[i]) < 1)
            ) {
                builtAt += now - heldAt
                heldAt = undefined
                animation.play()
                animation.startTime = builtAt
                return
            }
        }
        heldAt = undefined

        const props = entry.scheduleRender ? entry.getProps() : {}
        let isSync =
            isBusy ||
            isSeeked ||
            isMeasured ||
            MotionGlobalConfig.useManualTiming ||
            props.onUpdate ||
            props.transformTemplate ||
            entry.projection?.projecting_
        const byKey: Record<string, Track> = {}
        let end = Infinity
        let cycle = 0
        let isLoop = true
        let isRunning: unknown
        tracks.forEach((t) => {
            byKey[t.key_] = t
            t.snap_ = false
            if (t.sync_ || !(t.duration_ < Infinity)) isSync = true
            // Held (paused or at speed 0): the same at every time.
            if (t.hold_ !== null || !t.speed_) return
            isRunning = true
            const speed = Math.abs(t.speed_)
            if (t.total_ < Infinity) {
                end = Math.min(end, endOf(t))
            } else {
                if (t.local_(now) < t.delay_) {
                    end = Math.min(end, t.startTime! + t.delay_ / speed)
                }
                const { repeatDelay = 0, repeatType } = t.options_
                const period =
                    ((t.duration_ + repeatDelay) *
                        (repeatType && repeatType !== "loop" ? 2 : 1)) /
                    speed
                cycle ||= period
                if (period !== cycle) isLoop = false
            }
        })

        /**
         * Tracks that all hold on one native scroll timeline play on it.
         * Otherwise, or on the main thread, they follow it from JS.
         */
        let timeline = list[0].scroll_
        list.forEach((t) => {
            if (
                isSync ||
                t.scroll_ !== timeline ||
                t.hold_ === null ||
                t.repeat_
            )
                timeline = undefined
        })
        timeline || list.forEach((t) => t.follow_())

        if (isSync) {
            const isNew = !animation && !isTicking
            handOver(now)
            if (!isTicking) frame.update(tick, true)
            isTicking = true
            // Rebuilt after this frame's update step: shown in this frame.
            isNew && frameData.isProcessing && (tick(frameData), node.render_())
            return
        }

        if (isTicking) cancelFrame(tick)
        isTicking = false

        const parts: (Track | string)[] = []
        for (const key of transformPropOrder) {
            const t = byKey[key]
            const part = t || fn(key, readWritable(node, key))
            part && parts.push(part)
        }

        /**
         * Running tracks with the same timing and easings WAAPI can
         * express play as their own keyframes, with every other value
         * held where it is.
         */
        let lead: Track | undefined
        let native: ReturnType<typeof nativeOf>
        let isNative = isRunning || timeline
        tracks.forEach((t) => {
            if (!isNative || ((t.hold_ !== null || !t.speed_) && !timeline))
                return
            const n = nativeOf(t)
            if (
                !n ||
                (native && (n[0] !== native[0] || "" + n[1] !== "" + native[1]))
            ) {
                isNative = false
            }
            native = n
            lead = t
        })

        /**
         * Long delays wait off the compositor: until they end the tracks
         * show their first keyframes, as they would on the main thread.
         */
        const wait =
            isNative && !timeline
                ? lead!.startTime! + lead!.delay_ / lead!.speed_ - now
                : 0
        if (wait > 50) {
            handOver(now)
            tracks.forEach((t) => {
                const { motionValue: value, keyframes: k } = t.options_
                const v = value?.get()
                // An unset value shows its default (or the style it read).
                t.hold_ === null &&
                    (v === undefined
                        ? k[0] !== transformDefault(t.key_)
                        : v !== k[0]) &&
                    t.tick_(now)
            })
            timer = setTimeout(schedule, wait)
            return
        }

        let next: Animation
        if (isNative) {
            const {
                keyframes: k,
                times,
                repeat = 0,
                repeatType,
            } = lead!.options_
            const transform: string[] = []
            for (let i = 0; i < k.length; i++) {
                transform.push(sample(parts, now, i))
            }
            let easing = native![1]
            const frames: PropertyIndexedKeyframes = { transform }
            if (times) frames.offset = times
            if (Array.isArray(easing)) {
                frames.easing = easing
                easing = "linear"
            }
            next = (element as HTMLElement).animate(frames, {
                delay: lead!.delay_,
                duration: lead!.duration_,
                easing,
                iterations: repeat + 1,
                direction: repeatType === "reverse" ? "alternate" : "normal",
                fill: "both",
            })
            next.playbackRate = lead!.speed_
            timeline || (next.startTime = builtAt = lead!.startTime!)
        } else if (timeline) {
            /**
             * Sampled over the timeline, which each track spans, delay
             * included, as one followed from JS does.
             */
            const transform: string[] = []
            for (let i = 0; i <= 100; i++) {
                transform.push(
                    sample(parts, 0, 0, (t) =>
                        t.at_((i / 100) * (t.delay_ + t.duration_))
                    )
                )
            }
            next = (element as HTMLElement).animate(
                { transform },
                { duration: 1000, fill: "both" }
            )
        } else {
            let iterations = 1
            if (end === Infinity) {
                end = now + (cycle || 1000)
                if (isLoop) iterations = Infinity
            }
            const span = end - now
            const count = isRunning ? Math.min(Math.ceil(span / 10), 600) : 1
            const keyframes: string[] = []
            for (let i = 0; i <= count; i++) {
                keyframes.push(sample(parts, now + (span * i) / count))
            }
            next = (element as HTMLElement).animate(
                { transform: keyframes },
                { duration: span, iterations, fill: "both" }
            )
            next.startTime = builtAt = now
        }
        rate = isNative ? lead!.speed_ : 1
        // Only an animation of playing tracks can pause and play with them
        built = list.every((t) => t.hold_ === null) ? list : []
        speeds = list.map((t) => t.speed_)
        if (timeline) {
            next.timeline = timeline.timeline!
            timeline.onAttach?.(next)
        } else next.onfinish = schedule
        next.oncancel = () => {
            // Cancelled from outside: carry on on the main thread, from now.
            isBusy = true
            handOver(time.now())
            schedule()
        }
        release()
        animation = node.waapi_ = next
    }

    const comp: any = {
        node_: node,
        own_: own,
        join_: (track: Track, isPlay?: boolean) => {
            if (!tracks.has(track)) isMeasured = false
            tracks.add(track)
            if (isPlay) isSeeked = false
            schedule()
        },
        leave_: (track: Track) => tracks.delete(track) && schedule(),
        change_: (track: Track, isSeek?: boolean) => {
            if (tracks.has(track)) {
                if (isSeek) {
                    isSeeked = true
                    // Ticking already: the next tick shows the seek.
                    if (isTicking && !animation) return
                }
                schedule()
            }
        },
    }

    /**
     * Before each write: transform values changed from outside while the
     * compositor plays need a rebuild, and every frame, the main thread.
     */
    const render = node.render_
    node.render_ = () => {
        if (animation) {
            let isExternal: unknown
            for (const key of node.dirty_) {
                let isOther = isTransformKey(key) && !own.has(key)
                tracks.forEach((t) => t.key_ === key && (isOther = false))
                if (isOther) isExternal = true
            }
            if (isExternal) {
                const now = time.now()
                if (now - lastExternal < 50) isBusy = true
                lastExternal = now
                schedule()
            }
        }
        own.clear()
        render()
    }

    node.handOff_ = () => {
        isMeasured = true
        if (animation) {
            handOver(time.now())
            isTicking || frame.update(tick, true)
            isTicking = true
        }
    }

    compositors.set(element, comp)
    return comp
}
