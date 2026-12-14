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
import { isResolving } from "../../keyframes/resolver"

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

/**
 * Values still resolving their keyframes start in the next frame: the
 * compositors wait for them (rendered in the same frame either way), so
 * they're built once, with every value of the call.
 */
const rebuildSoon = () =>
    isResolving() ? frame.render(rebuildAll) : rebuildAll()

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
 * A running track as WAAPI keyframes: when they start (wall time, once
 * the delay ends), how long they run (one iteration, at speed 1),
 * iterations, direction, speed, offsets, values and the easing of each
 * segment (undefined where WAAPI can't run it, so it's sampled).
 * Undefined if it can't be composed at all.
 */
type Native = [
    number,
    number,
    number,
    string,
    number,
    number[],
    any[],
    (string | undefined)[]
]

const nativeOf = (t: Track): Native | undefined => {
    const o: any = t.options_
    const { keyframes, type, repeat = 0, repeatType } = o
    const n = keyframes.length
    const factory = getGenerator(type)
    const d = t.duration_
    let easings: any[] = []
    const isTween = factory === tween
    if (
        t.speed_ < 0 ||
        (repeat && o.repeatDelay) ||
        // Only its velocity moves it: it's sampled.
        (!isTween && keyframes[0] === keyframes[1])
    ) {
        return
    }
    if (!t.mapOutput_ && keyframes.every(isNumber)) {
        if (isTween) {
            let ease = o.ease || "easeInOut"
            if (
                supportsLinearEasing() ||
                ![].concat(ease).some((e) => typeof e === "function")
            ) {
                ease = mapEasingToNativeEasing(ease, d)
                for (let i = 1; i < n; i++) {
                    easings.push(Array.isArray(ease) ? ease[i - 1] : ease)
                }
            }
        } else {
            const [from, to] = keyframes
            if (n === 2 && supportsLinearEasing()) {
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
                let ease = key && curves.get(key)
                if (!ease) {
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
                easings = [ease]
            }
        }
    }
    return [
        t.startTime! + t.delay_ / t.speed_,
        d,
        repeat + 1,
        repeat && repeatType === "reverse" ? "alternate" : "normal",
        t.speed_,
        o.times || keyframes.map((_: any, i: number) => i / (n - 1)),
        keyframes,
        easings,
    ]
}

/**
 * The keyframe index `offsets` has at or before `u`: -1 before the first.
 */
const indexAt = (offsets: number[], u: number) => {
    let k = -1
    while (k < offsets.length - 1 && offsets[k + 1] <= u) k++
    return k
}

const byTime = (a: number, b: number) => a - b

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
    /** Seeked since the last rebuild: retimed if it can be. */
    let hasSeeked: unknown
    /** Measured by projection: main thread until a new animation joins. */
    let isMeasured: unknown
    /** Only a track's end is due: the WAAPI animation already plays past it. */
    let isEndOnly: unknown
    /** The WAAPI animation plays tracks past their ends. */
    let isSpread: unknown
    /** Something besides the tracks' timing changed: rebuilt, not retimed. */
    let needsBuild: unknown
    let lastExternal = -Infinity
    /**
     * The tracks the WAAPI animation was built from while they all
     * played, with their times and speeds then, and its own time then,
     * speed and length: a pause, seek or speed change made to every one
     * is made to it.
     */
    let built: Track[] = []
    let locals: number[] = []
    let speeds: number[] = []
    let base = 0
    let rate = 1
    let length = 0
    /** Rebuilds once a delay ends, or finishes a track that ends early. */
    let timer: ReturnType<typeof setTimeout> | undefined

    /**
     * Rebuilt once after changes: in this frame's render step if a frame
     * runs (so it shows in this frame), else in a microtask.
     */
    const run = () => isScheduled && rebuild()
    const schedule = (isRetime?: unknown) => {
        isEndOnly = false
        isRetime || (needsBuild = true)
        if (!isScheduled) {
            isScheduled = true
            rebuilds.push(run) === 1 && queueMicrotask(rebuildSoon)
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
     * Wakes when the first track ends before the WAAPI animation does, to
     * finish it without a rebuild.
     */
    const arm = (now: number) => {
        let next = Infinity
        let last = 0
        tracks.forEach((t) => {
            const end = endOf(t)
            if (end < Infinity) {
                end > now + 1 && (next = Math.min(next, end))
                last = Math.max(last, end)
            }
        })
        isSpread &&
            next < last - 1 &&
            (timer = setTimeout(() => {
                const wasScheduled = isScheduled
                schedule()
                isEndOnly = !wasScheduled
            }, next - now + 1))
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
        const seeked = hasSeeked
        const build = needsBuild
        isScheduled = hasSeeked = needsBuild = false
        clearTimeout(timer)

        if (!tracks.size) {
            isBusy = isSeeked = false
            if (isTicking) cancelFrame(tick)
            isTicking = false
            handOver(now)
            return
        }

        const list = [...tracks]
        const props = entry.scheduleRender ? entry.getProps() : {}
        let isSync =
            isBusy ||
            isSeeked ||
            isMeasured ||
            MotionGlobalConfig.useManualTiming ||
            props.onUpdate ||
            props.transformTemplate ||
            entry.projection?.projecting_
        if (animation && !isSync) {
            // Tracks that ended early: it plays on as it is.
            if (isEndOnly) return arm(now)
            /**
             * Every track paused, played, seeked or sped up alike since
             * the WAAPI animation was built: it's retimed to match.
             */
            let elapsed: number | undefined
            let r = 0
            const c =
                !build &&
                list.length === built.length &&
                list.every((t, i) => {
                    const e = (t.local_(now) - locals[i]) / speeds[i]
                    const tr = t.hold_ === null ? t.speed_ / speeds[i] : 0
                    if (elapsed === undefined) {
                        elapsed = e
                        r = tr
                    }
                    return t === built[i] && Math.abs(e - elapsed) < 1 && tr === r
                }) &&
                r >= 0 &&
                base + elapsed! * rate
            if (
                c !== false &&
                c < length &&
                (c >= 0 || (!seeked && base < 0))
            ) {
                const a: any = animation
                if (r) {
                    r *= rate
                    /**
                     * Only the speed changed: setting playbackRate and
                     * startTime would restart it on the compositor, which
                     * can show the underlying style for a frame.
                     */
                    a.updatePlaybackRate &&
                    a.playState === "running" &&
                    Math.abs(a.currentTime - c) < 20
                        ? a.playbackRate !== r && a.updatePlaybackRate(r)
                        : ((a.playbackRate = r), (a.startTime = now - c / r))
                } else {
                    // Held without pause(), which WebKit settles late.
                    a.startTime = null
                    a.currentTime = c
                }
                // The element's style shows where they're held.
                list.forEach((t) => t.hold_ === null || t.tick_(t.hold_, true))
                return arm(now)
            }
        }
        // A seek the WAAPI animation can't follow: main thread until played.
        if (seeked) isSync = isSeeked = true

        const byKey: Record<string, Track> = {}
        let end = Infinity
        let cycle = 0
        let isLoop = true
        tracks.forEach((t) => {
            byKey[t.key_] = t
            t.snap_ = false
            if (t.sync_ || !(t.duration_ < Infinity)) isSync = true
            // Held (paused or at speed 0): the same at every time.
            if (t.hold_ !== null || !t.speed_) return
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

        /**
         * The tracks that move, and the transform's parts in order: those
         * tracks, and the functions of every other value where it is.
         * Other values (opacity) are keyframe lists of their own.
         */
        const moving = list.filter(
            (t) => timeline || (t.hold_ === null && t.speed_)
        )
        const lists: Record<string, any[]> = {}
        const extras: Track[] = []
        const parts: (Track | string)[] = []
        for (const key of transformPropOrder) {
            const t = byKey[key]
            const part = t
                ? moving.includes(t)
                    ? t
                    : fn(key, t.at_(t.local_(now)))
                : fn(key, readWritable(node, key))
            part && parts.push(part)
        }
        if (parts.length) lists.transform = []
        tracks.forEach(
            (t) => isTransformKey(t.key_) || (extras.push(t), (lists[t.key_] = []))
        )
        const offsets: number[] = []
        const easing: string[] = []
        const push = (u: number, at: (t: Track) => any) => {
            offsets.push(u)
            let transform = ""
            for (const part of parts) {
                transform +=
                    typeof part === "string" ? part : fn(part.key_, at(part))
            }
            lists.transform?.push(transform || "none")
            for (const t of extras) {
                lists[t.key_].push(moving.includes(t) ? at(t) : t.at_(t.local_(now)))
            }
        }

        /**
         * The moving tracks as one timeline, from the first start to the
         * last end, each holding its first keyframe before it starts and
         * its last after it ends. Each span between keyframes has the
         * easing of the tracks that move over it where they agree and
         * each moves across it whole (or linearly). Spans that can't be
         * followed exactly are sampled, as keyframes the browser runs
         * linearly between, at most 25 and 32ms apart: once, so the
         * WAAPI animation isn't rebuilt until something changes.
         */
        const natives = moving.map(nativeOf)
        let [start, duration, iterations, direction, speed] = (natives[0] ||
            []) as Native
        let isComposed: unknown = moving.length && natives.every(Boolean)
        isSpread = false
        natives.forEach((n) => {
            if (n) {
                if (n[2] !== iterations || n[3] !== direction || n[4] !== speed)
                    isComposed = false
                isSpread ||=
                    Math.abs(n[0] - start) > 1 || Math.abs(n[1] - duration) > 1
            }
        })
        if (timeline) {
            // Over the timeline, each track spans it, delay included.
            start = 0
            duration = speed = 1
            isSpread = false
        } else if (isSpread) {
            if (iterations > 1) isComposed = false
            start = Math.min(...natives.map((n) => n![0]))
            duration = Math.max(
                ...natives.map((n) => (n![0] - start) * speed + n![1])
            )
        }

        if (isComposed) {
            const own = natives.map((n, j) => {
                const t = moving[j]
                const total = t.delay_ + t.duration_
                return n![5].map((o) =>
                    timeline
                        ? (t.delay_ + o * t.duration_) / total
                        : isSpread
                        ? Math.round(
                              (((n![0] - start) * speed + o * n![1]) /
                                  duration) *
                                  1e6
                          ) / 1e6
                        : o
                )
            })
            const union = [...new Set([0, 1, ...own.flat()])].sort(byTime)
            let unfit = 0
            const eases = union.slice(1).map((b, i) => {
                const a = union[i]
                let ease: string | undefined = "linear"
                let found: string | undefined
                let isExact = true
                natives.forEach((n, j) => {
                    const o = own[j]
                    const v = n![6]
                    const k = indexAt(o, a)
                    if (k < 0 || k >= v.length - 1 || v[k] === v[k + 1]) return
                    const e = n![7][k]
                    if (
                        !e ||
                        ((o[k] !== a || o[k + 1] !== b) && e !== "linear") ||
                        (found && found !== e)
                    ) {
                        isExact = false
                    }
                    ease = found = e
                })
                if (isExact) return ease
                unfit += b - a
            })
            if (unfit && iterations > 1) isComposed = false
            else {
                const step = Math.max(
                    timeline ? 0 : (32 * speed) / duration,
                    unfit / 25
                )
                const at = (u: number, i: number, isSample?: boolean) => (
                    t: Track
                ) => {
                    const j = moving.indexOf(t)
                    const o = own[j]
                    const v = natives[j]![6]
                    const k = indexAt(o, union[i])
                    return k >= 0 &&
                        k < v.length - 1 &&
                        v[k] !== v[k + 1] &&
                        (isSample || o[k] !== u)
                        ? t.at_(
                              timeline
                                  ? u * (t.delay_ + t.duration_)
                                  : (start + (u * duration) / speed - t.startTime!) *
                                        speed
                          )
                        : v[Math.max(k, 0)]
                }
                union.forEach((u, i) => {
                    push(u, at(u, i))
                    const ease = eases[i]
                    if (i < eases.length) {
                        for (
                            let s = u + step;
                            !ease && s < union[i + 1] - step / 2;
                            s += step
                        ) {
                            easing.push("linear")
                            push(s, at(s, i, true))
                        }
                        easing.push(ease || "linear")
                    }
                })
            }
        }

        if (isComposed) {
            /**
             * Long delays wait off the compositor: until they end the
             * tracks show their first keyframes, as they would on the
             * main thread.
             */
            const wait = timeline ? 0 : start - now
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
        } else {
            /**
             * Otherwise they're sampled together from now until the first
             * of them ends (or for a cycle of loops), and rebuilt then. A
             * loop that starts again in that time is sampled either side
             * of the jump.
             */
            offsets.length = easing.length = 0
            for (const key in lists) lists[key] = []
            isSpread = false
            iterations = speed = 1
            direction = "normal"
            if (end === Infinity) {
                end = now + (cycle || 1000)
                if (isLoop) iterations = Infinity
            }
            start = now
            duration = end - now
            const times: number[] = []
            for (
                let w = now;
                w < end;
                w += moving.length ? Math.max(16, duration / 50) : duration
            ) {
                times.push(w)
            }
            times.push(end)
            moving.forEach((t) => {
                const { repeatType, repeatDelay = 0 } = t.options_
                const begin = t.startTime! + t.delay_ / t.speed_
                const period = (t.duration_ + repeatDelay) / t.speed_
                if (t.repeat_ && period > 0 && (!repeatType || repeatType === "loop")) {
                    for (
                        let w = begin + period * Math.ceil((now - begin) / period);
                        w < end;
                        w += period
                    ) {
                        w > now && times.push(w, w + 0.01)
                    }
                }
            })
            times.sort(byTime).forEach((w) =>
                push((w - now) / duration, (t) => t.at_(t.local_(w)))
            )
        }

        const frames: PropertyIndexedKeyframes = lists
        if (offsets.length > 2) frames.offset = offsets
        // One span eases the whole animation, as Motion 15 sets it.
        if (easing[1] && easing.some((e) => e !== "linear")) {
            frames.easing = [...easing, "linear"]
        }
        const next = (element as HTMLElement).animate(frames, {
            easing: easing[1] ? undefined : easing[0],
            duration: timeline ? 1000 : duration,
            iterations,
            direction: direction as PlaybackDirection,
            fill: "both",
        })
        // Only an animation of playing tracks can be retimed with them.
        built = timeline || !list.every((t) => moving.includes(t)) ? [] : list
        locals = list.map((t) => t.local_(now))
        speeds = list.map((t) => t.speed_)
        base = (now - start) * speed
        rate = speed
        length = duration * iterations
        if (timeline) {
            next.timeline = timeline.timeline!
            timeline.onAttach?.(next)
        } else {
            speed !== 1 && (next.playbackRate = speed)
            next.startTime = start
            next.onfinish = () => schedule()
        }
        next.oncancel = () => {
            // Cancelled from outside: carry on on the main thread, from now.
            isBusy = true
            handOver(time.now())
            schedule()
        }
        release()
        animation = node.waapi_ = next
        arm(now)
    }

    const comp: any = {
        node_: node,
        own_: own,
        join_: (track: Track, isPlay?: boolean) => {
            const has = tracks.has(track)
            if (!has) isMeasured = false
            tracks.add(track)
            if (isPlay) isSeeked = false
            schedule(has)
        },
        /**
         * A track that reached its end on the compositor, which the WAAPI
         * animation already shows, needs nothing rebuilt.
         */
        leave_: (track: Track) =>
            tracks.delete(track) &&
            ((track.state === "finished" && animation && tracks.size) ||
                schedule()),
        change_: (track: Track, isSeek?: boolean) => {
            if (tracks.has(track)) {
                if (isSeek) {
                    // Ticking already: the next tick shows the seek.
                    if (isTicking && !animation) return (isSeeked = true)
                    hasSeeked = true
                }
                schedule(1)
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
