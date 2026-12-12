import { cancelFrame, frame } from "../../frame/index"
import { isDragActive, pinching } from "../../gestures/drag/lock"
import { press } from "../../gestures/press"
import type { VisualElement } from "../../render/VisualElement"
import { callLater, setActive } from "./utils"

/**
 * `whileTap`, `onTapStart`, `onTap` and `onTapCancel`, with the `tap`
 * options, `propagate={{ tap: false }}` and `globalTapTarget`. A press
 * during which a drag (or a pinch) starts is cancelled.
 */
export const TapGesture = (ve: VisualElement) => {
    let cancel: VoidFunction | undefined
    let key: string | undefined

    const update = () => {
        const { tap = {}, propagate, globalTapTarget } = ve.getProps()
        const { count, countTimeout, hold, repeat } = tap
        const stopPropagation = propagate?.tap === false
        const next = JSON.stringify([tap, stopPropagation, globalTapTarget])
        if (next === key || !ve.current) return
        key = next
        cancel?.()
        cancel = press(
            globalTapTarget ? window : (ve.current as any),
            (_, startEvent) => {
                let dragged = false
                const wasDragging = isDragActive()
                const check = () => {
                    dragged ||= !wasDragging && isDragActive()
                }
                frame.postRender(check, true)
                setActive(ve, "whileTap", true)
                callLater(ve, "onTapStart", startEvent)
                return {
                    onActive: () =>
                        hold && repeat && callLater(ve, "onTap", startEvent),
                    onRepeat: () => callLater(ve, "onTap", startEvent),
                    onComplete: (endEvent, { success }) => {
                        cancelFrame(check)
                        check()
                        /**
                         * A pinch cancels the press, but `whileTap` lasts
                         * until the pinch ends.
                         */
                        const end = () => {
                            if (pinching.elements_.size) {
                                frame.postRender(end)
                            } else {
                                setActive(ve, "whileTap", false)
                                callLater(
                                    ve,
                                    success && !dragged
                                        ? "onTap"
                                        : "onTapCancel",
                                    endEvent
                                )
                            }
                        }
                        end()
                    },
                }
            },
            { count, countTimeout, hold, repeat, stopPropagation }
        )
    }

    return {
        update,
        unmount: () => cancel?.(),
    }
}
