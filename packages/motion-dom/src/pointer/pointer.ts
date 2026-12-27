import { localPoint } from "../geometry/plane"
import { observeHits, type PoseHit } from "./observe-hits"
import type { PoseLayout } from "../pose/pose"
import { addToScope } from "../scope/active"
import {
    resolveElements,
    type ElementOrSelector,
} from "../utils/resolve-elements"

/**
 * One pointer sample. `x` and `y` are in the stream element's own
 * pixels, through any transforms of it and its ancestors. `time` is in
 * milliseconds, on the same clock as the frame loop.
 *
 * @public
 */
export interface PointerSample {
    x: number
    y: number
    clientX: number
    clientY: number
    pointerId: number
    pressure: number
    time: number
}

/**
 * Two consecutive samples of one pointer. Coalesced samples are kept, so
 * a fast movement inside one frame still arrives as every step it made.
 *
 * @public
 */
export interface PointerSegment {
    from: PointerSample
    to: PointerSample
}

export interface PointerEvents {
    /**
     * Every sample, hovering or pressed.
     */
    point: (sample: PointerSample) => void
    /**
     * The first sample of a press.
     */
    start: (sample: PointerSample) => void
    /**
     * Every movement between two samples during a press, and while
     * hovering if anything listens for segments.
     */
    segment: (segment: PointerSegment) => void
    /**
     * A completed press, with its stroke: samples at least 2px apart.
     * A cancelled press breaks the stroke and sends no `end`.
     */
    end: (stroke: PointerSample[]) => void
    /**
     * The stream stopped.
     */
    stop: () => void
}

/**
 * A stream of samples from the pointer over an element, from `pointer()`.
 *
 * @public
 */
export interface PointerStream {
    readonly element: HTMLElement
    /**
     * The latest sample of the press, while pressed.
     */
    readonly pressed: PointerSample | undefined
    readonly stopped: boolean
    on<K extends keyof PointerEvents>(
        name: K,
        callback: PointerEvents[K]
    ): VoidFunction
    /**
     * Used by `layout.on("hit", stream, callback)`. The stream brings
     * the detector, so a pose that's only dragged carries none of it.
     * A stream made for this alone stops when its last observer does.
     */
    observe(
        name: "hit",
        layout: PoseLayout,
        callback: (hit: PoseHit) => void
    ): VoidFunction
    stop(): void
}

/**
 * Some WebKit pointer events carry a timestamp with a different origin
 * from the frame loop's. Align the clocks once, keeping the spacing of
 * samples within a batch.
 */
let timeOffset: number | undefined
const align = (timeStamp: number) => {
    if (timeOffset === undefined) {
        const now = performance.now()
        timeOffset = timeStamp > now + 1000 ? now - timeStamp : 0
    }
    return timeStamp + timeOffset
}

/**
 * Follow the pointer over an element as a stream of samples, and of
 * segments between them.
 *
 * ```javascript
 * const pen = pointer(canvas)
 *
 * pen.on("segment", ({ from, to }) => {
 *     ctx.moveTo(from.x, from.y)
 *     ctx.lineTo(to.x, to.y)
 * })
 * ```
 *
 * A press is followed until it ends, so a stroke continues outside the
 * element. Only the primary pointer is followed.
 *
 * @public
 */
export function pointer(elementOrSelector: ElementOrSelector): PointerStream {
    const element = resolveElements(elementOrSelector)[0] as HTMLElement
    const events = new AbortController()
    const { signal } = events
    const listeners: { [K in keyof PointerEvents]: Set<PointerEvents[K]> } = {
        point: new Set(),
        start: new Set(),
        segment: new Set(),
        end: new Set(),
        stop: new Set(),
    }
    const send = <K extends keyof PointerEvents>(
        name: K,
        ...args: Parameters<PointerEvents[K]>
    ) => listeners[name].forEach((fn) => (fn as any)(...args))

    let id: number | undefined
    let stroke: PointerSample[] | undefined
    let previous: PointerSample | undefined
    const local = localPoint(element)
    /**
     * Whether anything subscribed directly. A stream made inline for
     * `layout.on("hit", pointer(stage), fn)` stops with its observers.
     */
    let held = false
    let observers = 0

    /**
     * Touch would scroll the page and cancel the press.
     */
    const touchAction = element.style.touchAction
    if (!touchAction) element.style.touchAction = "none"

    function sample(event: PointerEvent) {
        if (!event.isPrimary || (id !== undefined && id !== event.pointerId))
            return

        /**
         * One measurement of the element's plane for the whole batch.
         */
        const convert = local.measure()
        const batch = event.getCoalescedEvents?.()
        const { pointerId } = event

        for (const e of batch?.length ? batch : [event]) {
            const { clientX, clientY } = e
            const p = convert({ x: clientX, y: clientY })
            if (!isFinite(p.x) || !isFinite(p.y)) {
                previous = undefined
                continue
            }
            const to: PointerSample = {
                x: p.x,
                y: p.y,
                clientX,
                clientY,
                pointerId,
                pressure: e.pressure,
                time: align(e.timeStamp),
            }

            /**
             * A coalesced move can cross a target and come back within a
             * frame, so every adjacent pair of samples is a segment.
             */
            if (listeners.segment.size || id !== undefined) {
                const from = previous
                previous = to
                if (event.type === "pointerdown") send("start", to)
                else if (from && from.pointerId === pointerId) {
                    send("segment", { from, to })
                }
            }

            send("point", to)

            if (stroke) {
                const last = stroke[stroke.length - 1]
                if (!last || Math.hypot(last.x - to.x, last.y - to.y) >= 2) {
                    stroke.push(to)
                }
            }
        }
    }

    const listen = <K extends keyof WindowEventMap>(
        target: EventTarget,
        type: K,
        callback: (event: WindowEventMap[K]) => void,
        options?: AddEventListenerOptions
    ) =>
        target.addEventListener(type, callback as EventListener, {
            signal,
            ...options,
        })

    /**
     * A press is followed on the window until it ends, so a stroke
     * continues outside the element. The pointer isn't captured: capture
     * would retarget the press's click away from buttons in the element.
     */
    let press: AbortController | undefined

    listen(element, "pointerdown", (event) => {
        if (!event.isPrimary || id !== undefined || event.button !== 0) return
        previous = undefined
        id = event.pointerId
        stroke = []
        press = new AbortController()
        const options = { signal: press.signal, capture: true }
        const view = element.ownerDocument.defaultView || window
        listen(view, "pointermove", sample, options)
        listen(view, "pointerup", finish, options)
        listen(view, "pointercancel", finish, options)
        sample(event)
    })
    listen(element, "pointermove", (event) => id === undefined && sample(event))
    listen(element, "pointerleave", (event) => {
        if (id === undefined && event.pointerId === previous?.pointerId) {
            previous = undefined
        }
    })

    function finish(event: PointerEvent) {
        if (event.pointerId !== id) return
        const complete = event.type === "pointerup"
        if (complete) sample(event)
        const points = stroke!
        end()
        if (complete) send("end", points)
    }

    function end() {
        press?.abort()
        id = stroke = previous = press = undefined
    }

    const stream: PointerStream = {
        element,
        get pressed() {
            return id !== undefined ? previous : undefined
        },
        get stopped() {
            return signal.aborted
        },
        on(name, callback) {
            if (signal.aborted) return () => {}
            held = true
            listeners[name].add(callback as any)
            return () => {
                listeners[name].delete(callback as any)
                if (!listeners.segment.size && id === undefined) {
                    previous = undefined
                }
            }
        },
        observe(name, layout, callback) {
            if (name !== "hit") {
                throw new TypeError(`Unknown pointer event: ${name}`)
            }
            observers++
            let done = false
            const release = () => {
                if (done) return
                done = true
                /**
                 * Stopped a task later, so a stream that's observed again
                 * straight away (a framework effect re-running) lives on.
                 */
                if (!--observers && !held) {
                    queueMicrotask(() => observers || held || stream.stop())
                }
            }
            /**
             * The detector's own subscriptions don't hold the stream.
             */
            const wasHeld = held
            const off = observeHits(layout, stream, callback, release)
            held = wasHeld
            return () => {
                off()
                release()
            }
        },
        stop() {
            if (signal.aborted) return
            events.abort()
            end()
            if (!touchAction) element.style.touchAction = ""
            send("stop")
            for (const name in listeners) {
                listeners[name as keyof PointerEvents].clear()
            }
        },
    }

    addToScope(stream.stop)
    return stream
}
