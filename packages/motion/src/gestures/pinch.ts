import { animateMotionValue } from "../animation/animate-motion-value"
import type { SpringOptions } from "../animation/types"
import { delayMs } from "../frame/delay"
import { cancelFrame, frame } from "../frame/index"
import type { VisualElement } from "../render/VisualElement"
import { bindToScope } from "../scope/current"
import { mixNumber } from "../utils/mix-number"
import type { ElementOrSelector } from "../utils/resolve-elements"
import { pinching, setDragLock } from "./drag/lock"
import type { Point } from "./pan/session"
import { getVisualElement } from "./pan/visual-element"
import { setupGesture } from "./utils/setup"

export interface PinchInfo {
    /** The point between the fingers (or the cursor), client coordinates. */
    point: Point
    /** How far `point` moved since the start. */
    offset: Point
    /** Finger spread since the start: 2 is twice as far apart. */
    scale: number
    /** Degrees the fingers turned since the start. */
    rotate: number
}

export interface PinchLimits {
    min?: number
    max?: number
}

export type PinchHandler = (event: Event, info: PinchInfo) => void

export interface PinchOptions {
    scale?: boolean | PinchLimits
    rotate?: boolean | (PinchLimits & { snap?: number })
    pan?: boolean
    /** The pivot: under the pointer, or a point of the element as fractions of its size. */
    origin?: "pointer" | Point
    /** Movement past the limits, 0 to 1, default 0.35. */
    elastic?: number | PinchLimits
    snapToOrigin?: boolean
    /** The spring of release animations. */
    transition?: SpringOptions
}

export interface PinchGestureOptions extends PinchOptions {
    onStart?: PinchHandler
    onMove?: PinchHandler
    onEnd?: PinchHandler
}

export type PinchStart = (
    element: Element,
    startEvent: Event
) => void | PinchHandler | { onPinch?: PinchHandler; onComplete?: PinchHandler }

/** 1: two pointers, 2: ctrl + wheel (trackpads), 3: Safari gesture events */
type Input = 0 | 1 | 2 | 3

/** Math.PI / 180, as a literal: a global read would survive tree shaking */
const toRadians = 0.017453292519943295

const limit = (
    value: number,
    limits: unknown,
    elastic: PinchGestureOptions["elastic"] = 0.35
) => {
    if (limits && typeof limits === "object") {
        const { min, max } = limits as PinchLimits
        const e = (edge: "min" | "max") =>
            typeof elastic === "object" ? elastic[edge] || 0 : elastic
        if (min !== undefined && value < min) {
            return mixNumber(min, value, e("min"))
        }
        if (max !== undefined && value > max) {
            return mixNumber(max, value, e("max"))
        }
    }
    return value
}

const clamp = (value: number, limits: unknown) => limit(value, limits, 0)

/**
 * The pinch gesture of an element, shared by `pinch()` and the `motion`
 * component: scales, rotates and moves the element (through its visual
 * element's `scale`, `rotate`, `x` and `y`) so the content under the
 * fingers stays under them. Options are read from `getOptions()` when
 * needed. Returns a function that removes it, ending a running pinch.
 */
export const pinchGesture = (
    element: Element,
    visualElement: VisualElement,
    getOptions: () => PinchGestureOptions
): VoidFunction => {
    const pointers = new Map<number, Point>()
    const controller = new AbortController()
    const { signal } = controller
    let input: Input = 0
    let latest: Event
    let pending = false
    let unlock: VoidFunction | null
    let endWheel: VoidFunction | undefined
    // The gesture so far, in client coordinates
    const point = { x: 0, y: 0 }
    const startPoint = { x: 0, y: 0 }
    let scale = 1
    let rotate = 0
    let startDistance: number
    let prevAngle: number
    // The element at the start
    let startScale: number
    let startRotate: number
    let startX: number
    let startY: number
    let centreX: number
    let centreY: number
    let pivotX: number
    let pivotY: number

    const getValue = (key: string, defaultValue: number) =>
        visualElement.getValue(key, defaultValue)!

    const read = (key: string, defaultValue: number) =>
        parseFloat(getValue(key, defaultValue).get()) || 0

    const getInfo = (): PinchInfo => ({
        point: { ...point },
        offset: { x: point.x - startPoint.x, y: point.y - startPoint.y },
        scale,
        rotate,
    })

    const measurePointers = () => {
        const [a, b] = pointers.values()
        point.x = (a.x + b.x) / 2
        point.y = (a.y + b.y) / 2
        const angle = Math.atan2(b.y - a.y, b.x - a.x) / toRadians
        const distance = Math.hypot(b.x - a.x, b.y - a.y)
        // Touches at one point: measure from the first spread instead
        if (!startDistance) {
            startDistance = distance
        } else {
            scale = distance / startDistance || 1
            rotate += ((angle - prevAngle + 540) % 360) - 180
        }
        prevAngle = angle
    }

    const start = (event: Event, type: Input) => {
        input = type
        latest = event
        scale = 1
        rotate = 0
        startDistance = undefined as any
        type === 1 && measurePointers()
        startPoint.x = point.x
        startPoint.y = point.y
        pinching.elements_.add(element)
        pinching.count_++
        unlock = setDragLock(true)

        const values = ["scale", "rotate", "x", "y"]
        values.forEach((key) => visualElement.getValue(key)?.stop())
        startScale = read("scale", 1) || 1
        startRotate = read("rotate", 0)
        startX = read("x", 0)
        startY = read("y", 0)

        const options = getOptions()
        const { left, top, width, height } = element.getBoundingClientRect()
        centreX = left + width / 2
        centreY = top + height / 2
        const { origin = options.pan === false ? undefined : "pointer" } =
            options
        if (origin === "pointer") {
            pivotX = point.x
            pivotY = point.y
        } else {
            /**
             * A point of the element, from its centre: unscaled box size,
             * then the element's scale and rotation.
             */
            const dx = origin ? ((origin.x - 0.5) * width) / startScale : 0
            const dy = origin ? ((origin.y - 0.5) * height) / startScale : 0
            const a = startRotate * toRadians
            pivotX =
                centreX + startScale * (dx * Math.cos(a) - dy * Math.sin(a))
            pivotY =
                centreY + startScale * (dx * Math.sin(a) + dy * Math.cos(a))
        }

        options.onStart?.(event, getInfo())
    }

    const process = () => {
        pending = false
        input === 1 && measurePointers()
        const options = getOptions()
        const { elastic, pan } = options
        const info = getInfo()
        let newScale = startScale
        let newRotate = startRotate
        if (options.scale !== false) {
            newScale = limit(startScale * scale, options.scale, elastic)
            getValue("scale", 1).set(newScale)
        }
        if (options.rotate !== false) {
            newRotate = limit(startRotate + rotate, options.rotate, elastic)
            getValue("rotate", 0).set(newRotate)
        }

        /**
         * Keep the content point that was under the pivot under it (moved
         * by the gesture's offset with `pan`): the element scales and
         * rotates about its centre, so move it to compensate.
         */
        const k = newScale / startScale
        const a = (newRotate - startRotate) * toRadians
        const dx = pivotX - centreX
        const dy = pivotY - centreY
        if (pan !== false || dx || dy) {
            const { x: ox, y: oy } =
                pan === false ? { x: 0, y: 0 } : info.offset
            getValue("x", 0).set(
                pivotX +
                    ox -
                    centreX +
                    startX -
                    k * (dx * Math.cos(a) - dy * Math.sin(a))
            )
            getValue("y", 0).set(
                pivotY +
                    oy -
                    centreY +
                    startY -
                    k * (dx * Math.sin(a) + dy * Math.cos(a))
            )
        }

        options.onMove?.(latest, info)
    }

    const schedule = (event: Event) => {
        latest = event
        pending = true
        frame.update(process)
    }

    const end = (event: Event) => {
        if (!input) return
        if (pending) {
            cancelFrame(process)
            process()
        }
        input = 0
        endWheel?.()
        pinching.elements_.delete(element)
        unlock?.()
        const options = getOptions()
        options.onEnd?.(event, getInfo())

        /**
         * Release: back inside the limits, to the nearest rotation snap,
         * or to the origin.
         */
        const { snapToOrigin, transition } = options
        const rotateOptions = options.rotate as any
        const animateTo = (
            key: string,
            target: number,
            defaultValue: number
        ) => {
            const value = getValue(key, defaultValue)
            const current = parseFloat(value.get() as any) || 0
            target !== current &&
                value.start(
                    animateMotionValue(
                        key,
                        value,
                        [current, target],
                        {
                            type: "spring",
                            visualDuration: 0.35,
                            bounce: 0.2,
                            ...transition,
                            velocity: value.getVelocity(),
                        },
                        visualElement
                    )
                )
        }
        if (options.scale !== false || snapToOrigin) {
            const current = read("scale", 1)
            animateTo(
                "scale",
                snapToOrigin ? 1 : clamp(current, options.scale),
                1
            )
        }
        if (options.rotate !== false || snapToOrigin) {
            const value = getValue("rotate", 0)
            const current = read("rotate", 0)
            const snap = snapToOrigin ? 360 : rotateOptions?.snap
            // Snap to where the rotation is heading
            const target = snap
                ? Math.round((current + value.getVelocity() * 0.2) / snap) *
                  snap
                : current
            animateTo(
                "rotate",
                snapToOrigin ? target : clamp(target, rotateOptions),
                0
            )
        }
        if (snapToOrigin) {
            animateTo("x", 0, 0)
            animateTo("y", 0, 0)
        }
    }

    const clientPoint = (event: any) => ({ x: event.clientX, y: event.clientY })

    const onWindowPointerDown = (event: PointerEvent) => {
        if (pointers.size === 1 && !pointers.has(event.pointerId) && !input) {
            pointers.set(event.pointerId, clientPoint(event))
            start(event, 1)
        }
    }

    const onPointerMove = (event: PointerEvent) => {
        const tracked = pointers.get(event.pointerId)
        if (tracked) {
            tracked.x = event.clientX
            tracked.y = event.clientY
            input === 1 && schedule(event)
        }
    }

    const onPointerUp = (event: PointerEvent) => {
        if (pointers.has(event.pointerId)) {
            // A move still pending is measured with both pointers
            input === 1 && end(event)
            pointers.delete(event.pointerId)
            pointers.size || removeWindowListeners()
        }
    }

    const windowListeners: [string, any][] = [
        ["pointerdown", onWindowPointerDown],
        ["pointermove", onPointerMove],
        ["pointerup", onPointerUp],
        ["pointercancel", onPointerUp],
    ]

    const removeWindowListeners = () =>
        windowListeners.forEach(([type, listener]) =>
            window.removeEventListener(type, listener, true)
        )

    // The first pointer must press the element, the second can land anywhere
    element.addEventListener(
        "pointerdown",
        ((event: PointerEvent) => {
            if (!pointers.size && !event.button) {
                pointers.set(event.pointerId, clientPoint(event))
                windowListeners.forEach(([type, listener]) =>
                    window.addEventListener(type, listener, true)
                )
            }
        }) as EventListener,
        { signal }
    )

    /**
     * Trackpad pinches arrive as ctrl + wheel. The page must not zoom, so
     * these listeners aren't passive.
     */
    const prevent = { passive: false, signal }
    element.addEventListener(
        "wheel",
        ((event: WheelEvent) => {
            if (!event.ctrlKey || (input && input !== 2)) return
            event.preventDefault()
            const cursor = clientPoint(event)
            if (!input) {
                point.x = cursor.x
                point.y = cursor.y
                start(event, 2)
            }
            point.x = cursor.x
            point.y = cursor.y
            scale *= Math.exp(-event.deltaY / 100)
            schedule(event)
            endWheel?.()
            endWheel = delayMs(() => end(latest), 150)
        }) as EventListener,
        prevent
    )

    // Safari
    element.addEventListener(
        "gesturestart",
        (event: any) => {
            event.preventDefault()
            if (!input) {
                Object.assign(point, clientPoint(event))
                start(event, 3)
            }
        },
        prevent
    )
    element.addEventListener(
        "gesturechange",
        (event: any) => {
            event.preventDefault()
            if (input === 3) {
                Object.assign(point, clientPoint(event))
                scale = event.scale
                rotate = event.rotation
                schedule(event)
            }
        },
        prevent
    )
    element.addEventListener(
        "gestureend",
        (event: any) => input === 3 && end(event),
        prevent
    )

    return () => {
        controller.abort()
        removeWindowListeners()
        pointers.clear()
        end(latest)
    }
}

/**
 * Lets elements be pinched with two fingers or a trackpad: they scale,
 * rotate and move with the gesture. `onPinchStart(element, event)` may
 * return a function called when the pinch ends, or `{ onPinch,
 * onComplete }`. Returns a function that removes the gesture.
 */
export function pinch(
    target: ElementOrSelector,
    onPinchStart?: PinchStart | PinchOptions,
    options?: PinchOptions
): VoidFunction {
    if (typeof onPinchStart !== "function") {
        options = onPinchStart
        onPinchStart = undefined
    }
    const startPinch = onPinchStart && bindToScope(onPinchStart)
    const [elements, { signal }, cancel] = setupGesture(target, {})

    elements.forEach((element: any) => {
        let handlers: ReturnType<PinchStart>
        const gestureOptions: PinchGestureOptions = {
            ...options,
            onStart: (event) => {
                handlers = startPinch?.(element, event)
            },
            onMove: (event, info) =>
                typeof handlers === "object" && handlers.onPinch?.(event, info),
            onEnd: (event, info) => {
                const ended = handlers
                handlers = undefined
                ;(typeof ended === "function" ? ended : ended?.onComplete)?.(
                    event,
                    info
                )
            },
        }
        const { style } = element
        const prevTouchAction = style.touchAction
        style.touchAction = "none"
        const stop = pinchGesture(
            element,
            getVisualElement(element),
            () => gestureOptions
        )
        signal!.addEventListener("abort", () => {
            stop()
            style.touchAction = prevTouchAction
        })
    })

    return cancel
}
