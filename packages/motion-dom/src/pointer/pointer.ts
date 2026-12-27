import { localPoint } from "../pose/local"
import { observeHits } from "./observe-hits"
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
 * A source of events that can be observed against something else, like
 * a pose's items for `"hit"`. The source brings the detector, so a pose
 * that's only dragged carries none of it.
 */
export interface Observable {
    observe(
        name: string,
        target: any,
        callback: (...args: any[]) => void
    ): VoidFunction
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
 * A press captures the pointer, so a stroke continues outside the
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
    let local: ReturnType<typeof localPoint> | undefined

    /**
     * Touch would scroll the page and cancel the press.
     */
    const touchAction = element.style.touchAction
    if (!touchAction) element.style.touchAction = "none"

    function release() {
        local?.stop()
        local = undefined
    }

    function sample(event: PointerEvent) {
        if (!event.isPrimary || (id !== undefined && id !== event.pointerId))
            return

        /**
         * One measurement of the element's plane for the whole batch.
         */
        if (!local) local = localPoint(element)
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

    const listen = <K extends keyof HTMLElementEventMap>(
        type: K,
        callback: (event: HTMLElementEventMap[K]) => void
    ) => element.addEventListener(type, callback, { signal })

    listen("pointerdown", (event) => {
        if (!event.isPrimary || id !== undefined || event.button !== 0) return
        previous = undefined
        id = event.pointerId
        stroke = []
        element.setPointerCapture?.(id)
        sample(event)
    })
    listen("pointermove", sample)
    listen("pointerleave", (event) => {
        if (id !== undefined) return
        if (event.pointerId === previous?.pointerId) previous = undefined
        release()
    })

    function finish(event: PointerEvent) {
        if (event.pointerId !== id) {
            if (event.pointerId === previous?.pointerId) previous = undefined
            return
        }
        const complete = event.type === "pointerup"
        if (complete) sample(event)
        const points = stroke!
        id = stroke = previous = undefined
        if (complete) send("end", points)
        /**
         * Hovering on after the press keeps measuring; otherwise let go
         * of the probes.
         */
        if (!element.matches(":hover")) release()
    }
    listen("pointerup", finish)
    listen("pointercancel", finish)
    listen("lostpointercapture", finish)

    const stream: PointerStream & Observable = {
        element,
        get pressed() {
            return id !== undefined ? previous : undefined
        },
        get stopped() {
            return signal.aborted
        },
        on(name, callback) {
            if (signal.aborted) return () => {}
            listeners[name].add(callback as any)
            return () => {
                listeners[name].delete(callback as any)
                if (!listeners.segment.size && id === undefined) {
                    previous = undefined
                }
            }
        },
        observe(name, target, callback) {
            if (name !== "hit") {
                throw new TypeError(`Unknown pointer event: ${name}`)
            }
            return observeHits(target, stream, callback)
        },
        stop() {
            if (signal.aborted) return
            events.abort()
            if (id !== undefined && element.hasPointerCapture?.(id)) {
                element.releasePointerCapture(id)
            }
            id = stroke = previous = undefined
            release()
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
