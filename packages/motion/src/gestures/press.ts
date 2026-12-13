import { cancelFrame, frame } from "../frame/index"
import { time } from "../frame/time"
import type { FrameData } from "../frame/types"
import { bindToScope } from "../scope/current"
import { isDragActive, pinching } from "./drag/lock"
import type { GestureTarget, OnPressStartEvent, PressOptions } from "./types"
import { isInside, setupGesture } from "./utils/setup"

/**
 * Pointer position. Fake events in tests may only carry page coordinates.
 */
const point = (event: any): number[] => [
    event.clientX ?? event.pageX,
    event.clientY ?? event.pageY,
]

const moved = (a: number[], b: number[], tolerance: number) =>
    Math.abs(a[0] - b[0]) > tolerance || Math.abs(a[1] - b[1]) > tolerance

const prevent = (event: Event) => event.preventDefault()

/**
 * Calls `onPressStart(element, event)` when a primary pointer presses an
 * element (or Enter is pressed while it has focus). A returned function, or
 * the `onComplete` of a returned handlers object, is called when the press
 * ends, with `{ success }`: whether it ended like a click.
 */
export const press = (
    target: GestureTarget,
    onPressStart: OnPressStartEvent,
    options: PressOptions = {}
): VoidFunction => {
    const { count = 1, countTimeout = 0.3, hold = 0, repeat = 0 } = options
    const holdMs = hold * 1000
    const repeatMs = repeat * 1000
    const timed = holdMs || repeatMs
    const [targets, eventOptions, cancel] = setupGesture(target, options)
    const start = bindToScope(onPressStart)

    targets.forEach((element: any) => {
        /**
         * Presses of the current `count` sequence that ended on the element.
         */
        let presses = 0
        let handlers: any
        let done: boolean | undefined
        /**
         * Removes the listeners of the press in progress (set while held).
         */
        let release: VoidFunction | undefined
        let lastEvent: PointerEvent
        let lastTime: number
        let reached: boolean
        let repeats: number
        let phaseStart: number
        let phaseLength: number
        let phaseFirst: boolean
        let keyDown: boolean | undefined

        const finish = (event: PointerEvent, success: boolean) => {
            release?.()
            cancelFrame(tick)
            presses = 0
            const onEnd = handlers
            handlers = undefined
            ;(typeof onEnd === "function" ? onEnd : onEnd?.onComplete)?.(
                event,
                { success }
            )
        }

        /**
         * While the final press is held: hold progress, `onActive` and
         * repeats. Between presses of a sequence: the count timeout.
         */
        const tick = ({ timestamp }: FrameData) => {
            if (release) {
                const elapsed = timestamp - phaseStart
                if (elapsed < phaseLength) {
                    handlers?.onHold?.(phaseFirst ? 0 : elapsed / phaseLength)
                    phaseFirst = false
                } else {
                    handlers?.onHold?.(1)
                    if (reached) {
                        handlers?.onRepeat?.(++repeats)
                    } else {
                        reached = true
                        handlers?.onActive?.()
                    }
                    phaseFirst = true
                    // Drift-free: each phase starts when the last one ended
                    phaseStart += phaseLength
                    phaseLength = repeatMs
                    repeatMs || cancelFrame(tick)
                }
            } else if (timestamp - lastTime > countTimeout * 1000) {
                finish(lastEvent, false)
            }
        }

        element.addEventListener(
            "pointerdown",
            (event: PointerEvent) => {
                if (
                    !event.isPrimary ||
                    event.button ||
                    element.disabled ||
                    release ||
                    (done && !presses)
                ) {
                    return
                }
                options.stopPropagation && event.stopPropagation()

                const now = time.now()
                const origin = point(event)

                // The next press of a sequence came too late or too far away
                if (
                    presses &&
                    (now - lastTime > countTimeout * 1000 ||
                        moved(origin, point(lastEvent), 30))
                ) {
                    finish(lastEvent, false)
                }
                cancelFrame(tick)

                if (!presses) {
                    done = options.once
                    repeats = 0
                    handlers = start(element, event)
                }

                const final = presses + 1 >= count
                reached = !holdMs
                const id = event.pointerId
                const pinches = pinching.count_

                /**
                 * Follow only the pointer that started the press. A pinch
                 * that started since is never a press: it cancels.
                 */
                const own =
                    (listener: (e: PointerEvent) => void) =>
                    (e: PointerEvent) =>
                        pinching.count_ !== pinches
                            ? finish(e, false)
                            : e.pointerId === id && listener(e)

                const onUp = (upEvent: PointerEvent) => {
                    const inside = isInside(element, upEvent.target)
                    if (final || !inside) {
                        finish(upEvent, inside && reached)
                    } else {
                        release!()
                        presses++
                        lastEvent = upEvent
                        lastTime = time.now()
                        frame.update(tick, true)
                    }
                }

                const listeners: [string, (event: any) => void][] = [
                    ["pointerup", own(onUp)],
                    ["pointercancel", own((e) => finish(e, false))],
                    [
                        "pointermove",
                        own((e) => {
                            // A long press, or a press that started a drag
                            moved(point(e), origin, 3) &&
                                (timed || isDragActive()) &&
                                finish(e, false)
                        }),
                    ],
                ]
                // Stop the touch context menu during a long press
                holdMs && listeners.push(["contextmenu", prevent])

                listeners.forEach(([type, listener]) =>
                    window.addEventListener(type, listener)
                )
                release = () => {
                    listeners.forEach(([type, listener]) =>
                        window.removeEventListener(type, listener)
                    )
                    release = undefined
                }

                if (final) {
                    reached && handlers?.onActive?.()
                    if (timed) {
                        phaseStart = now
                        phaseLength = holdMs || repeatMs
                        phaseFirst = true
                        frame.update(tick, true)
                    }
                }
            },
            eventOptions
        )

        eventOptions.signal!.addEventListener("abort", () => {
            release?.()
            cancelFrame(tick)
        })

        /**
         * Keyboard: Enter on the focused element presses it, through
         * pointer events so handlers always receive a PointerEvent.
         */
        if ("tabIndex" in element) {
            if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) {
                element.tabIndex = 0
            }

            const fire = (type: string) =>
                element.dispatchEvent(
                    new PointerEvent(type, { isPrimary: true, bubbles: true })
                )

            const onKeyUp = (event: KeyboardEvent) => {
                if (event.key === "Enter") {
                    keyDown = false
                    element.removeEventListener("keyup", onKeyUp)
                    fire("pointerup")
                }
            }

            const onKeyDown = (event: KeyboardEvent) => {
                // Held keys repeat keydown: those don't start new presses
                if (event.key === "Enter" && !keyDown) {
                    keyDown = true
                    element.addEventListener("keyup", onKeyUp, eventOptions)
                    fire("pointerdown")
                }
            }

            const onBlur = () => {
                element.removeEventListener("keydown", onKeyDown)
                element.removeEventListener("keyup", onKeyUp)
                element.removeEventListener("blur", onBlur)
                if (keyDown) {
                    keyDown = false
                    fire("pointercancel")
                }
            }

            const onFocus = () => {
                element.addEventListener("keydown", onKeyDown, eventOptions)
                element.addEventListener("blur", onBlur, eventOptions)
            }
            element.addEventListener("focus", onFocus, eventOptions)
            // Already focused (autofocus, or a gesture created again)
            element === document.activeElement && onFocus()
        }
    })

    return cancel
}
