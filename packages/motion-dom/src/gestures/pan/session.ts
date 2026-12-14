import { addDomEvent } from "../../events/add-dom-event"
import { addPointerEvent } from "../../events/add-pointer-event"
import { extractEventInfo } from "../../events/event-info"
import { cancelFrame, frame } from "../../frameloop/frame"
import { time } from "../../frameloop/sync-time"
import type { EventInfo } from "../../node/types"
import { isPrimaryPointer } from "../utils/is-primary-pointer"
import type { PanHandler, PanInfo } from "./types"
import { pipe, Point, TransformPoint } from "motion-utils"

interface PanSessionHandlers {
    onSessionStart: PanHandler
    onStart: PanHandler
    onMove: PanHandler
    onEnd: PanHandler
    onSessionEnd: PanHandler
    resumeAnimation: () => void
}

interface PanSessionOptions {
    transformPagePoint?: TransformPoint
    dragSnapToOrigin?: boolean | "x" | "y"
    distanceThreshold?: number
    contextWindow?: (Window & typeof globalThis) | null
    /**
     * Element being dragged. When provided, scroll events on its
     * ancestors and window are compensated so the gesture continues
     * smoothly during scroll.
     */
    element?: HTMLElement | null
    /**
     * Start panning from `event` straight away, as if the pointer had moved
     * there, rather than waiting for it to move past `distanceThreshold`.
     */
    immediate?: boolean
}

interface TimestampedPoint extends Point {
    timestamp: number
}

/**
 * One pointer's gesture, from its press until it lifts.
 */
export interface PanSession {
    /**
     * The pointer's points since the session started. The first is where
     * offsets are measured from. Public so pinch() can restart a drag
     * from where it leaves the element.
     */
    history: TimestampedPoint[]

    /**
     * The latest pointermove, which may not have been processed yet. Public,
     * with handlePointerMove, so Reorder.Board can pass one this session
     * hasn't processed on to the drag that carries on from it.
     */
    lastMoveEvent?: PointerEvent

    handlePointerMove(event: PointerEvent, info: EventInfo): void

    updateHandlers(handlers: Partial<PanSessionHandlers>): void

    /**
     * Removes the session's listeners, without callbacks.
     */
    end(): void
}

const overflowStyles = /*#__PURE__*/ new Set(["auto", "scroll"])

const getScroll = (target: Element | Window): Point =>
    target === window
        ? { x: window.scrollX, y: window.scrollY }
        : {
              x: (target as Element).scrollLeft,
              y: (target as Element).scrollTop,
          }

const subtractPoint = (a: Point, b: Point): Point => ({
    x: a.x - b.x,
    y: a.y - b.y,
})

/**
 * From the newest point and the newest one more than 100ms older (or the
 * oldest), unless that is the press, more than 200ms older, and a newer
 * point is there.
 */
const getVelocity = (history: TimestampedPoint[]): Point => {
    const { length } = history
    const last = history[length - 1]
    let from = last
    for (let i = length - 1; i >= 0; i--) {
        from = history[i]
        if (last.timestamp - from.timestamp > 100) break
    }

    if (
        from === history[0] &&
        length > 2 &&
        last.timestamp - from.timestamp > 200
    ) {
        from = history[1]
    }

    const seconds = (last.timestamp - from.timestamp) / 1000

    return seconds
        ? { x: (last.x - from.x) / seconds, y: (last.y - from.y) / seconds }
        : { x: 0, y: 0 }
}

const getPanInfo = (
    { point }: EventInfo,
    history: TimestampedPoint[]
): PanInfo => ({
    point,
    delta: subtractPoint(point, history[history.length - 1]),
    offset: subtractPoint(point, history[0]),
    velocity: getVelocity(history),
})

/**
 * Tracks one pointer from a press until it lifts. Moves are processed once
 * per frame, in the update step. Scrolls of the window and of the
 * element's scrollable ancestors move the point with them, so a pointer
 * held still over scrolling content stays on the same content point.
 */
export function createPanSession(
    event: PointerEvent,
    handlers: Partial<PanSessionHandlers>,
    {
        transformPagePoint,
        contextWindow,
        dragSnapToOrigin,
        distanceThreshold = 3,
        element,
        immediate,
    }: PanSessionOptions = {}
): PanSession {
    let startEvent: PointerEvent | undefined

    /**
     * The latest move, transformed by transformPagePoint, and as it was
     * read: it's transformed again each frame so transformPagePoint sees
     * the current parent matrix.
     */
    let moveInfo: EventInfo | undefined
    let rawMoveInfo: EventInfo | undefined

    /**
     * Whether a pointermove has arrived since the last updatePoint.
     */
    let hasPendingMove: boolean | undefined

    let removeListeners: Function | undefined
    let removeScrollListeners: Function | undefined

    /**
     * Scroll positions of scrollable ancestors and window.
     */
    const scrollPositions = new Map<Element | Window, Point>()

    /**
     * The pointer that started the session. Touch and mouse can each be
     * primary at once, so another pointer's moves and release are ignored.
     * Events without a pointerId (e.g. a MouseEvent passed to
     * dragControls.start) can't be matched, so they count as the same.
     */
    const { pointerId } = event
    const isOtherPointer = (e: PointerEvent) =>
        pointerId != null && e.pointerId != null && e.pointerId !== pointerId

    const transformPoint = (info: EventInfo) =>
        transformPagePoint ? { point: transformPagePoint(info.point) } : info

    /**
     * For element scroll, move the origin, as pageX/pageY don't change.
     * For window scroll, move the latest point, as they would.
     */
    const handleScroll = (target: Element | Window) => {
        const initial = scrollPositions.get(target)
        if (!initial) return

        const current = getScroll(target)
        const delta = subtractPoint(current, initial)
        if (!delta.x && !delta.y) return

        if (target === window) {
            if (moveInfo) {
                moveInfo.point.x += delta.x
                moveInfo.point.y += delta.y
            }
        } else {
            session.history[0].x -= delta.x
            session.history[0].y -= delta.y
        }

        scrollPositions.set(target, current)
        frame.update(updatePoint, true)
    }

    const updatePoint = () => {
        const { lastMoveEvent, history } = session
        if (!(lastMoveEvent && moveInfo)) return
        hasPendingMove = false

        if (rawMoveInfo) moveInfo = transformPoint(rawMoveInfo)

        const info = getPanInfo(moveInfo, history)
        const { point, offset } = info

        /**
         * Only start panning once the pointer has moved past the
         * threshold.
         */
        if (
            !startEvent &&
            !(Math.sqrt(offset.x ** 2 + offset.y ** 2) >= distanceThreshold)
        )
            return

        history.push({ ...point, timestamp: time.now() })

        const { onStart, onMove } = handlers

        if (!startEvent) {
            onStart?.(lastMoveEvent, info)
            startEvent = lastMoveEvent
        }

        onMove?.(lastMoveEvent, info)
    }

    const handlePointerUp = (e: PointerEvent, info: EventInfo) => {
        if (isOtherPointer(e)) return

        // Browsers flush a coalesced pointermove immediately before
        // pointerup, so the final move can still be waiting for a frame.
        hasPendingMove && updatePoint()
        session.end()

        const { onEnd, onSessionEnd, resumeAnimation } = handlers

        /**
         * Resume an animation the press stopped, if the pointer didn't drag
         * or the element snaps back to its origin.
         */
        if (dragSnapToOrigin || !startEvent) resumeAnimation?.()

        if (!(session.lastMoveEvent && moveInfo)) return

        const panInfo = getPanInfo(
            e.type === "pointercancel" ? moveInfo : transformPoint(info),
            session.history
        )

        startEvent && onEnd?.(e, panInfo)
        onSessionEnd?.(e, panInfo)
    }

    const session: PanSession = {
        history: [],
        handlePointerMove: (e, info) => {
            if (isOtherPointer(e)) return

            /**
             * This event's pageX/pageY already include any window scroll
             * that hasn't fired its scroll event yet. Settle it now, so
             * that scroll event doesn't add it to the new point a second
             * time.
             */
            handleScroll(window)

            session.lastMoveEvent = e
            rawMoveInfo = info
            moveInfo = transformPoint(info)
            hasPendingMove = true

            // Throttle pointermoves to once per frame
            frame.update(updatePoint, true)
        },
        updateHandlers: (next) => {
            handlers = next
        },
        end: () => {
            removeListeners?.()
            removeScrollListeners?.()
            scrollPositions.clear()
            cancelFrame(updatePoint)
        },
    }

    // If we have more than one touch, don't start detecting this gesture
    if (!isPrimaryPointer(event)) return session

    if (immediate) distanceThreshold = 0
    contextWindow ||= window

    const info = extractEventInfo(event)
    const initialInfo = transformPoint(info)

    /**
     * Stamp the origin with time.now(), not frameData.timestamp: when
     * the frameloop is idle, frameData.timestamp is from the last frame
     * that ran, which can be seconds old, and a fast flick from a
     * standstill would then report near-zero velocity. See #1747.
     */
    session.history.push({ ...initialInfo.point, timestamp: time.now() })

    handlers.onSessionStart?.(event, getPanInfo(initialInfo, session.history))

    // Listen in the capture phase so a descendant calling
    // stopPropagation() (e.g. in its own pointerup handler) can't
    // prevent the gesture from ending. See #2794.
    const eventOptions = { passive: true, capture: true }
    removeListeners = pipe(
        addPointerEvent(
            contextWindow,
            "pointermove",
            session.handlePointerMove,
            eventOptions
        ),
        addPointerEvent(
            contextWindow,
            "pointerup",
            handlePointerUp,
            eventOptions
        ),
        addPointerEvent(
            contextWindow,
            "pointercancel",
            handlePointerUp,
            eventOptions
        )
    )

    if (element) {
        for (
            let parent = element.parentElement;
            parent;
            parent = parent.parentElement
        ) {
            const { overflowX, overflowY } = getComputedStyle(parent)
            if (overflowStyles.has(overflowX) || overflowStyles.has(overflowY)) {
                scrollPositions.set(parent, getScroll(parent))
            }
        }

        scrollPositions.set(window, getScroll(window))

        removeScrollListeners = pipe(
            // Capture listener catches element scroll events as they bubble
            addDomEvent(
                window,
                "scroll",
                (e) => handleScroll(e.target as Element),
                { capture: true }
            ),
            // Direct window scroll listener (window scroll doesn't bubble)
            addDomEvent(window, "scroll", () => handleScroll(window), {})
        )
    }

    if (immediate) {
        session.handlePointerMove(event, info)
        updatePoint()
    }

    return session
}

/**
 * Makes a pan session with `new`, as the old class did. The result is a
 * plain object, not `instanceof PanSession`.
 */
export const PanSession = createPanSession as unknown as new (
    ...args: Parameters<typeof createPanSession>
) => PanSession
