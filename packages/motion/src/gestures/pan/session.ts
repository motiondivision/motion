import { cancelFrame, frame } from "../../frame/index"
import { time } from "../../frame/time"
import { MotionGlobalConfig } from "../../config"

export interface Point {
    x: number
    y: number
}

export interface PanInfo {
    /** Pointer position in page coordinates. */
    point: Point
    /** Movement since the last processed move. */
    delta: Point
    /** Movement since the press. */
    offset: Point
    /** Pointer velocity in px per second. */
    velocity: Point
}

export type PanHandler = (event: PointerEvent, info: PanInfo) => void

export interface PanHandlers {
    /** The pointer pressed. */
    onSessionStart?: PanHandler
    /** The pointer moved past the threshold: the pan starts. */
    onStart?: PanHandler
    /** A move of a started pan, once per frame. */
    onMove?: PanHandler
    /** The pointer of a started pan lifted. */
    onEnd?: PanHandler
    /** The pointer lifted, whether the pan started or not. */
    onSessionEnd?: PanHandler
}

export interface PanSessionOptions {
    transformPagePoint?: (point: Point) => Point
    /** Scrolling ancestors of this element move the pointer with them. */
    element?: Element
    /** Px the pointer must move before the pan starts, default 3. */
    threshold?: number
}

export interface PanSession {
    /** The current handlers: replace them to update mid-gesture. */
    handlers_: PanHandlers
    /** Ends the session as if its pointer lifted (by default with its latest event). */
    finish_(event?: PointerEvent): void
    /** Removes the session's listeners, without callbacks. */
    end_(): void
    /** Velocity only counts movement from now on. */
    reset_(): void
}

/** Points kept for velocity, a ring of [x, y, time] triples. */
const historySize = 16
/** Velocity looks at the pointer's last 100ms. */
const velocityWindow = 100

const zero = (): Point => ({ x: 0, y: 0 })

/**
 * Tracks one pointer from a press until it lifts. Moves are applied once
 * per frame, in the update step (every frame once the pan started, held
 * still or not): `point` is in page coordinates, and
 * includes scrolls of the window and of the element's ancestors since the
 * press, so a pointer held still over scrolling content stays on the
 * same content point.
 */
export const createPanSession = (
    event: PointerEvent,
    handlers: PanHandlers,
    { transformPagePoint, element, threshold = 3 }: PanSessionOptions = {}
): PanSession => {
    const { pointerId } = event
    const history: number[] = []
    let head = 0
    let count = 0
    let latest = event
    let started = false
    let pending = false
    /**
     * The pointer position when its event fired, minus the window scroll
     * then (its viewport position): the window scroll at processing time
     * is added back.
     */
    let clientX: number
    let clientY: number
    let eventTime: number
    /** Scroll of each ancestor when last seen, and their total change. */
    const scrolls = new Map<EventTarget, number[]>()
    const scrolled = zero()

    const read = (e: PointerEvent) => {
        clientX = e.pageX - scrollX
        clientY = e.pageY - scrollY
        /**
         * When the event fired: not the clock of the current task, which
         * events dispatched together (tests) would share.
         */
        eventTime = MotionGlobalConfig.useManualTiming
            ? time.now()
            : performance.now()
    }

    const getPoint = (): Point => {
        const point = {
            x: clientX + scrollX + scrolled.x,
            y: clientY + scrollY + scrolled.y,
        }
        // Copy: a transform may return a shared object
        const { x, y } = transformPagePoint ? transformPagePoint(point) : point
        return { x, y }
    }

    const record = ({ x, y }: Point) => {
        const i = head * 3
        history[i] = x
        history[i + 1] = y
        history[i + 2] = eventTime
        head = (head + 1) % historySize
        count < historySize && count++
    }

    /**
     * From the newest point and the oldest within the velocity window, or
     * the one just before the newest if none is that recent.
     */
    const getVelocity = (): Point => {
        const velocity = zero()
        const last = ((head + historySize - 1) % historySize) * 3
        let from = -1
        for (let n = 1; n < count; n++) {
            const i = ((head + historySize - 1 - n) % historySize) * 3
            const isOld = history[last + 2] - history[i + 2] > velocityWindow
            if (!isOld || from < 0) from = i
            if (isOld) break
        }
        if (from >= 0) {
            const seconds = (history[last + 2] - history[from + 2]) / 1000
            if (seconds > 0) {
                velocity.x = (history[last] - history[from]) / seconds
                velocity.y = (history[last + 1] - history[from + 1]) / seconds
            }
        }
        return velocity
    }

    read(event)
    const start = getPoint()
    let last = start
    record(start)

    const info = (point: Point, delta: Point): PanInfo => ({
        point,
        delta,
        offset: { x: point.x - start.x, y: point.y - start.y },
        velocity: getVelocity(),
    })

    const process = () => {
        // A frame without a new event: the pointer held still until now
        pending || (eventTime = time.now())
        pending = false
        const point = getPoint()
        record(point)
        const moveInfo = info(point, {
            x: point.x - last.x,
            y: point.y - last.y,
        })
        last = point
        const { onStart, onMove } = session.handlers_
        if (!started) {
            if (Math.hypot(moveInfo.offset.x, moveInfo.offset.y) < threshold) {
                return
            }
            started = true
            /**
             * From now on every frame is a move, so velocity falls to 0
             * while the pointer is held still.
             */
            frame.update(process, true)
            onStart?.(latest, moveInfo)
        }
        onMove?.(latest, moveInfo)
    }

    const schedule = () => {
        pending = true
        frame.update(process)
    }

    const onPointerMove = (e: PointerEvent) => {
        if (e.pointerId === pointerId) {
            latest = e
            read(e)
            schedule()
        }
    }

    const onPointerUp = (e: PointerEvent) => {
        e.pointerId === pointerId && session.finish_(e)
    }

    const onScroll = (e: Event) => {
        const target: any = e.target
        const prev = scrolls.get(target)
        if (prev) {
            scrolled.x += target.scrollLeft - prev[0]
            scrolled.y += target.scrollTop - prev[1]
            prev[0] = target.scrollLeft
            prev[1] = target.scrollTop
        } else if (target !== document) {
            return
        }
        eventTime = time.now()
        schedule()
    }

    // Capture: children that stop propagation can't hide the pointer
    const options = { capture: true, passive: true }
    const listeners: [string, any][] = [
        ["pointermove", onPointerMove],
        ["pointerup", onPointerUp],
        ["pointercancel", onPointerUp],
        ["scroll", onScroll],
    ]

    const session: PanSession = {
        handlers_: handlers,
        finish_: (e = latest) => {
            // A move that arrived in the same frame as the release counts
            if (pending) {
                cancelFrame(process)
                process()
            }
            session.end_()
            const endInfo = info(last, zero())
            const { onEnd, onSessionEnd } = session.handlers_
            started && onEnd?.(e, endInfo)
            onSessionEnd?.(e, endInfo)
        },
        end_: () => {
            cancelFrame(process)
            listeners.forEach(([type, listener]) =>
                window.removeEventListener(type, listener, options)
            )
        },
        reset_: () => {
            count = 0
            record(last)
        },
    }

    if (element) {
        const root = document.documentElement
        for (
            let parent = element.parentElement;
            parent && parent !== root && parent !== document.body;
            parent = parent.parentElement
        ) {
            scrolls.set(parent, [parent.scrollLeft, parent.scrollTop])
        }
    }

    listeners.forEach(([type, listener]) =>
        window.addEventListener(type, listener, options)
    )

    handlers.onSessionStart?.(event, info(start, zero()))

    return session
}
