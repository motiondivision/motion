import { addDomEvent } from "../../events/add-dom-event"
import { addPointerEvent } from "../../events/add-pointer-event"
import { extractEventInfo } from "../../events/event-info"
import { cancelFrame, frame } from "../../frameloop/frame"
import { time } from "../../frameloop/sync-time"
import type { EventInfo } from "../../node/types"
import { isPrimaryPointer } from "../utils/is-primary-pointer"
import type { PanHandler, PanInfo } from "./types"
import {
    millisecondsToSeconds,
    noop,
    pipe,
    Point,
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

    /**
     * The latest pointermove, which may not have been processed yet. Public,
     * with handlePointerMove, so Reorder.Board can pass one this session
     * hasn't processed on to the drag that carries on from it.
     */
    lastMoveEvent?: PointerEvent

    handlePointerMove: (
        event: PointerEvent,
        info: EventInfo,
        preventSelection?: boolean
    ) => void

    private handlers: Partial<PanSessionHandlers>
    private removeListeners?: VoidFunction

    constructor(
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
    ) {
        this.handlers = handlers
        if (!isPrimaryPointer(event)) {
            this.handlePointerMove = noop
            return
        }

        if (immediate) distanceThreshold = 0
        const target = contextWindow || window

        /**
         * Touch and mouse can each be primary at once. Events without a
         * pointerId (e.g. a MouseEvent passed to dragControls.start) can't
         * be matched, so they count as the same pointer.
         */
        const { pointerId } = event
        const isOtherPointer = (e: PointerEvent) =>
            pointerId != null &&
            e.pointerId != null &&
            e.pointerId !== pointerId

        const transform = (info: EventInfo) =>
            transformPagePoint
                ? { point: transformPagePoint(info.point) }
                : info

        const info = extractEventInfo(event)
        const initialInfo = transform(info)

        /**
         * Stamp the origin with time.now(), not frameData.timestamp: when
         * the frameloop is idle, frameData.timestamp is from the last frame
         * that ran, which can be seconds old, and a fast flick from a
         * standstill would then report near-zero velocity. See #1747.
         */
        this.history = [{ ...initialInfo.point, timestamp: time.now() }]

        const { onSessionStart } = handlers
        onSessionStart &&
            onSessionStart(event, getPanInfo(initialInfo, this.history))

        let started = false
        let hasPendingMove = false
        let rawMove: EventInfo | undefined
        let lastMove: EventInfo | undefined

        const updatePoint = () => {
            if (!this.lastMoveEvent || !rawMove) return
            hasPendingMove = false

            // Re-transform each frame to pick up animated parent transforms.
            lastMove = transform(rawMove)
            const info = getPanInfo(lastMove, this.history)
            const { point, offset } = info
            if (
                !started &&
                !(Math.sqrt(offset.x ** 2 + offset.y ** 2) >= distanceThreshold)
            )
                return

            this.history.push({ ...point, timestamp: time.now() })
            const { onStart, onMove } = this.handlers
            if (!started) {
                onStart?.(this.lastMoveEvent, info)
                started = true
            }
            onMove?.(this.lastMoveEvent, info)
        }

        const scroll =
            element &&
            trackScroll(element, (target, delta) => {
                if (target === window) {
                    // Window scroll changes pageX/pageY, so move the latest point.
                    if (lastMove) {
                        lastMove.point.x += delta.x
                        lastMove.point.y += delta.y
                    }
                } else {
                    // Element scroll leaves pageX/pageY unchanged. Move the origin.
                    this.history[0].x -= delta.x
                    this.history[0].y -= delta.y
                }
                frame.update(updatePoint, true)
            })

        this.handlePointerMove = (event, info, preventSelection) => {
            if (isOtherPointer(event)) return
            if (preventSelection) event.preventDefault()

            // pageX/pageY already include any pending window scroll. Settle
            // it before the new point so the scroll event won't add it twice.
            scroll?.update(window)
            this.lastMoveEvent = event
            rawMove = info
            lastMove = transform(info)
            hasPendingMove = true
            frame.update(updatePoint, true)
        }

        const handlePointerUp = (event: PointerEvent, info: EventInfo) => {
            if (isOtherPointer(event)) return

            // Browsers can flush a coalesced pointermove just before pointerup.
            if (hasPendingMove) updatePoint()
            this.end()

            const { onEnd, onSessionEnd, resumeAnimation } = this.handlers
            if (dragSnapToOrigin || !started) resumeAnimation?.()
            if (!this.lastMoveEvent || !lastMove) return

            const panInfo = getPanInfo(
                event.type === "pointercancel" ? lastMove : transform(info),
                this.history
            )
            if (started) onEnd?.(event, panInfo)
            onSessionEnd?.(event, panInfo)
        }

        // WebKit can scroll a selection into the dragged item's growing
        // overflow. Cancel native mouse moves from the first one, leaving
        // pointerdown focus and touch scrolling alone. See #4053.
        const preventSelection =
            event.pointerType === "mouse" && scroll?.hasScrollableAncestor

        // Capture so a descendant calling stopPropagation() can't prevent
        // the gesture from ending. See #2794.
        const options = { passive: !preventSelection, capture: true }
        const removePointerListeners = pipe(
            addPointerEvent(
                target,
                "pointermove",
                (event, info) =>
                    this.handlePointerMove(event, info, preventSelection),
                options
            ),
            addPointerEvent(target, "pointerup", handlePointerUp, options),
            addPointerEvent(target, "pointercancel", handlePointerUp, options)
        )
        this.removeListeners = () => {
            removePointerListeners()
            scroll?.stop()
            cancelFrame(updatePoint)
        }

        if (immediate) {
            this.handlePointerMove(event, info)
            updatePoint()
        }
    }

    updateHandlers(handlers: Partial<PanSessionHandlers>) {
        this.handlers = handlers
    }

    end() {
        this.removeListeners?.()
    }
}

/**
 * Track scroll changes on the window and scrollable ancestors of a drag.
 */
function trackScroll(
    element: HTMLElement,
    onScroll: (target: Element | Window, delta: Point) => void
) {
    const positions = new Map<Element | Window, Point>()
    for (
        let parent = element.parentElement;
        parent;
        parent = parent.parentElement
    ) {
        const { overflowX, overflowY } = getComputedStyle(parent)
        if (overflowStyles.has(overflowX) || overflowStyles.has(overflowY)) {
            positions.set(parent, getScroll(parent))
        }
    }
    const hasScrollableAncestor = positions.size > 0
    positions.set(window, getScroll(window))

    const update = (target: Element | Window) => {
        const initial = positions.get(target)
        if (!initial) return

        const current = getScroll(target)
        const delta = subtractPoint(current, initial)
        if (delta.x === 0 && delta.y === 0) return

        positions.set(target, current)
        onScroll(target, delta)
    }

    return {
        hasScrollableAncestor,
        update,
        stop: pipe(
            addDomEvent(window, "scroll", (e) => update(e.target as Element), {
                capture: true,
            }),
            addDomEvent(window, "scroll", () => update(window), {}),
            () => positions.clear()
        ),
    }
}

const getScroll = (target: Element | Window): Point =>
    target === window
        ? { x: window.scrollX, y: window.scrollY }
        : {
              x: (target as Element).scrollLeft,
              y: (target as Element).scrollTop,
          }

function subtractPoint(a: Point, b: Point): Point {
    return { x: a.x - b.x, y: a.y - b.y }
}

function getPanInfo(
    { point }: EventInfo,
    history: TimestampedPoint[]
): PanInfo {
    return {
        point,
        delta: subtractPoint(point, history[history.length - 1]),
        offset: subtractPoint(point, history[0]),
        velocity: getVelocity(history),
    }
}

/**
 * Measure velocity over the last 100ms of movement, using the point
 * just before that window or the oldest available point.
 */
function getVelocity(history: TimestampedPoint[]): Point {
    const last = history[history.length - 1]
    let from = last
    for (let i = history.length - 2; i >= 0; i--) {
        from = history[i]
        if (last.timestamp - from.timestamp > 100) break
    }

    // A long hold before the first move shouldn't dilute a flick.
    if (
        from === history[0] &&
        history.length > 2 &&
        last.timestamp - from.timestamp > 200
    ) {
        from = history[1]
    }

    const seconds = millisecondsToSeconds(last.timestamp - from.timestamp)
    if (!seconds) return { x: 0, y: 0 }

    const x = (last.x - from.x) / seconds
    const y = (last.y - from.y) / seconds
    return { x: x === Infinity ? 0 : x, y: y === Infinity ? 0 : y }
}
