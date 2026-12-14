import { addDomEvent } from "../../events/add-dom-event"
import { addPointerEvent } from "../../events/add-pointer-event"
import { extractEventInfo } from "../../events/event-info"
import { cancelFrame, frame } from "../../frameloop/frame"
import { time } from "../../frameloop/sync-time"
import type { EventInfo } from "../../node/types"
import { isPrimaryPointer } from "../utils/is-primary-pointer"
import type { PanHandler } from "./types"
import {
    millisecondsToSeconds,
    pipe,
    Point,
    secondsToMilliseconds,
    TransformPoint,
} from "motion-utils"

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

const overflowStyles = /*#__PURE__*/ new Set(["auto", "scroll"])

export class PanSession {
    /**
     * The pointer's points since the session started. The first is where
     * offsets are measured from. Public so pinch() can restart a drag
     * from where it leaves the element.
     */
    history: TimestampedPoint[]

    private startEvent?: PointerEvent

    /**
     * The latest pointermove, which may not have been processed yet. Public,
     * with handlePointerMove, so Reorder.Board can pass one this session
     * hasn't processed on to the drag that carries on from it.
     */
    lastMoveEvent?: PointerEvent

    private lastMoveEventInfo?: EventInfo

    /**
     * Raw (untransformed) event info, re-transformed each frame
     * so transformPagePoint sees the current parent matrix.
     */
    private lastRawMoveEventInfo?: EventInfo

    /**
     * Whether a pointermove has arrived since the last updatePoint.
     */
    private hasPendingMove?: boolean

    private transformPagePoint?: TransformPoint

    private handlers: Partial<PanSessionHandlers> = {}

    private removeListeners?: Function

    /**
     * For determining if an animation should resume after it is interrupted
     */
    private dragSnapToOrigin: boolean | "x" | "y"

    /**
     * The distance after which panning should start.
     */
    private distanceThreshold: number

    /**
     * Scroll positions of scrollable ancestors and window.
     */
    private scrollPositions: Map<Element | Window, Point> = new Map()

    /**
     * The pointer that started the session. Touch and mouse can each be
     * primary at once, so another pointer's moves and release are ignored.
     */
    private pointerId?: number
    private preventSelection?: boolean

    /**
     * Events without a pointerId (e.g. a MouseEvent passed to
     * dragControls.start) can't be matched, so they count as the same.
     */
    private isOtherPointer = ({ pointerId }: PointerEvent) =>
        this.pointerId != null &&
        pointerId != null &&
        pointerId !== this.pointerId

    /**
     * Cleanup function for scroll listeners.
     */
    private removeScrollListeners?: Function

    constructor(
        event: PointerEvent,
        handlers: Partial<PanSessionHandlers>,
        {
            transformPagePoint,
            contextWindow,
            dragSnapToOrigin = false,
            distanceThreshold = 3,
            element,
            immediate,
        }: PanSessionOptions = {}
    ) {
        // If we have more than one touch, don't start detecting this gesture
        if (!isPrimaryPointer(event)) return

        this.pointerId = event.pointerId
        this.dragSnapToOrigin = dragSnapToOrigin
        this.handlers = handlers
        this.transformPagePoint = transformPagePoint
        this.distanceThreshold = immediate ? 0 : distanceThreshold
        const target = contextWindow || window

        const info = extractEventInfo(event)
        const initialInfo = transformPoint(info, this.transformPagePoint)
        const { point } = initialInfo

        /**
         * Stamp the origin with time.now(), not frameData.timestamp: when
         * the frameloop is idle, frameData.timestamp is from the last frame
         * that ran, which can be seconds old, and a fast flick from a
         * standstill would then report near-zero velocity. See #1747.
         */
        this.history = [{ ...point, timestamp: time.now() }]

        const { onSessionStart } = handlers
        onSessionStart &&
            onSessionStart(event, getPanInfo(initialInfo, this.history))

        if (element) {
            this.startScrollTracking(element)
            // The window is always tracked. A second entry means the
            // dragged element is inside a scrollable container.
            this.preventSelection =
                event.pointerType === "mouse" && this.scrollPositions.size > 1
        }

        // Listen in the capture phase so a descendant calling
        // stopPropagation() (e.g. in its own pointerup handler) can't
        // prevent the gesture from ending. See #2794.
        const eventOptions = { passive: !this.preventSelection, capture: true }
        this.removeListeners = pipe(
            addPointerEvent(
                target,
                "pointermove",
                this.handlePointerMove,
                eventOptions
            ),
            addPointerEvent(
                target,
                "pointerup",
                this.handlePointerUp,
                eventOptions
            ),
            addPointerEvent(
                target,
                "pointercancel",
                this.handlePointerUp,
                eventOptions
            )
        )

        if (immediate) {
            this.handlePointerMove(event, info)
            this.updatePoint()
        }
    }

    /**
     * Start tracking scroll on ancestors and window.
     */
    private startScrollTracking(element: HTMLElement): void {
        // Store initial scroll positions for scrollable ancestors
        let current = element.parentElement
        while (current) {
            const style = getComputedStyle(current)
            if (
                overflowStyles.has(style.overflowX) ||
                overflowStyles.has(style.overflowY)
            ) {
                this.scrollPositions.set(current, getScroll(current))
            }
            current = current.parentElement
        }

        // Track window scroll
        this.scrollPositions.set(window, getScroll(window))

        this.removeScrollListeners = pipe(
            // Capture listener catches element scroll events as they bubble
            addDomEvent(window, "scroll", this.onElementScroll, {
                capture: true,
            }),
            // Direct window scroll listener (window scroll doesn't bubble)
            addDomEvent(window, "scroll", this.onWindowScroll, {})
        )
    }

    private onElementScroll = (event: Event): void => {
        this.handleScroll(event.target as Element)
    }

    private onWindowScroll = (): void => {
        this.handleScroll(window)
    }

    /**
     * Handle scroll compensation during drag.
     *
     * For element scroll: adjusts history origin since pageX/pageY doesn't change.
     * For window scroll: adjusts lastMoveEventInfo since pageX/pageY would change.
     */
    private handleScroll(target: Element | Window): void {
        const initial = this.scrollPositions.get(target)
        if (!initial) return

        const isWindow = target === window
        const current = getScroll(target)

        const delta = { x: current.x - initial.x, y: current.y - initial.y }
        if (delta.x === 0 && delta.y === 0) return

        if (isWindow) {
            // Window scroll: pageX/pageY changes, so update lastMoveEventInfo
            if (this.lastMoveEventInfo) {
                this.lastMoveEventInfo.point.x += delta.x
                this.lastMoveEventInfo.point.y += delta.y
            }
        } else {
            // Element scroll: pageX/pageY unchanged, so adjust history origin
            this.history[0].x -= delta.x
            this.history[0].y -= delta.y
        }

        this.scrollPositions.set(target, current)
        frame.update(this.updatePoint, true)
    }

    private updatePoint = () => {
        if (!(this.lastMoveEvent && this.lastMoveEventInfo)) return
        this.hasPendingMove = false

        // Re-transform raw point through current transformPagePoint so
        // animated parent transforms (e.g. rotation) are picked up each frame
        if (this.lastRawMoveEventInfo) {
            this.lastMoveEventInfo = transformPoint(
                this.lastRawMoveEventInfo,
                this.transformPagePoint
            )
        }

        const info = getPanInfo(this.lastMoveEventInfo, this.history)
        const isPanStarted = !!this.startEvent

        // Only start panning if the offset is larger than 3 pixels. If we make it
        // any larger than this we'll want to reset the pointer history
        // on the first update to avoid visual snapping to the cursor.
        const { point, offset } = info

        if (
            !isPanStarted &&
            !(
                Math.sqrt(offset.x ** 2 + offset.y ** 2) >=
                this.distanceThreshold
            )
        )
            return

        this.history.push({ ...point, timestamp: time.now() })

        const { onStart, onMove } = this.handlers

        if (!isPanStarted) {
            onStart?.(this.lastMoveEvent, info)
            this.startEvent = this.lastMoveEvent
        }

        onMove?.(this.lastMoveEvent, info)
    }

    handlePointerMove = (event: PointerEvent, info: EventInfo) => {
        if (this.isOtherPointer(event)) return

        // WebKit can scroll a selection into the dragged item's growing
        // overflow. Cancel the move before it starts, leaving focus on
        // pointerdown and touch scrolling alone.
        if (this.preventSelection && event.type === "pointermove") {
            event.preventDefault()
        }

        /**
         * This event's pageX/pageY already include any window scroll that
         * hasn't fired its scroll event yet. Settle it now, so that scroll
         * event doesn't add it to the new point a second time.
         */
        this.handleScroll(window)

        this.lastMoveEvent = event
        this.lastRawMoveEventInfo = info
        this.lastMoveEventInfo = transformPoint(info, this.transformPagePoint)
        this.hasPendingMove = true

        // Throttle mouse move event to once per frame
        frame.update(this.updatePoint, true)
    }

    private handlePointerUp = (event: PointerEvent, info: EventInfo) => {
        if (this.isOtherPointer(event)) return

        // Browsers flush a coalesced pointermove immediately before
        // pointerup, so the final move can still be waiting for a frame.
        this.hasPendingMove && this.updatePoint()
        this.end()

        const { onEnd, onSessionEnd, resumeAnimation } = this.handlers

        // Resume animation if dragSnapToOrigin is set OR if no drag started (user just clicked)
        // This ensures constraint animations continue when interrupted by a click
        if (this.dragSnapToOrigin || !this.startEvent) {
            resumeAnimation?.()
        }
        if (!(this.lastMoveEvent && this.lastMoveEventInfo)) return

        const panInfo = getPanInfo(
            event.type === "pointercancel"
                ? this.lastMoveEventInfo
                : transformPoint(info, this.transformPagePoint),
            this.history
        )

        this.startEvent && onEnd?.(event, panInfo)
        onSessionEnd?.(event, panInfo)
    }

    updateHandlers(handlers: Partial<PanSessionHandlers>) {
        this.handlers = handlers
    }

    end() {
        this.removeListeners?.()
        this.removeScrollListeners?.()
        this.scrollPositions.clear()
        cancelFrame(this.updatePoint)
    }
}

const getScroll = (target: Element | Window): Point =>
    target === window
        ? { x: window.scrollX, y: window.scrollY }
        : {
              x: (target as Element).scrollLeft,
              y: (target as Element).scrollTop,
          }

function transformPoint(
    info: EventInfo,
    transformPagePoint?: (point: Point) => Point
) {
    return transformPagePoint ? { point: transformPagePoint(info.point) } : info
}

function subtractPoint(a: Point, b: Point): Point {
    return { x: a.x - b.x, y: a.y - b.y }
}

function getPanInfo({ point }: EventInfo, history: TimestampedPoint[]) {
    return {
        point,
        delta: subtractPoint(point, lastDevicePoint(history)),
        offset: subtractPoint(point, startDevicePoint(history)),
        velocity: getVelocity(history, 0.1),
    }
}

function startDevicePoint(history: TimestampedPoint[]): TimestampedPoint {
    return history[0]
}

function lastDevicePoint(history: TimestampedPoint[]): TimestampedPoint {
    return history[history.length - 1]
}

function getVelocity(history: TimestampedPoint[], timeDelta: number): Point {
    if (history.length < 2) {
        return { x: 0, y: 0 }
    }

    let i = history.length - 1
    let timestampedPoint!: TimestampedPoint
    const lastPoint = lastDevicePoint(history)
    while (i >= 0) {
        timestampedPoint = history[i]
        if (
            lastPoint.timestamp - timestampedPoint.timestamp >
            secondsToMilliseconds(timeDelta)
        ) {
            break
        }
        i--
    }

    /**
     * If the selected point is the pointer-down origin (history[0]),
     * there are better movement points available, and the time gap
     * is suspiciously large (>2x timeDelta), use the next point instead.
     * This prevents stale pointer-down points from diluting velocity
     * in hold-then-flick gestures.
     */
    if (
        timestampedPoint === history[0] &&
        history.length > 2 &&
        lastPoint.timestamp - timestampedPoint.timestamp >
            secondsToMilliseconds(timeDelta) * 2
    ) {
        timestampedPoint = history[1]
    }

    const seconds = millisecondsToSeconds(
        lastPoint.timestamp - timestampedPoint.timestamp
    )
    if (seconds === 0) {
        return { x: 0, y: 0 }
    }

    const currentVelocity = {
        x: (lastPoint.x - timestampedPoint.x) / seconds,
        y: (lastPoint.y - timestampedPoint.y) / seconds,
    }

    if (currentVelocity.x === Infinity) {
        currentVelocity.x = 0
    }
    if (currentVelocity.y === Infinity) {
        currentVelocity.y = 0
    }

    return currentVelocity
}
