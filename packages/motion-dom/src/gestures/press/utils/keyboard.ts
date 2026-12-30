import { listen } from "../../utils/listen"
import { isPressing } from "./state"

/**
 * Fire pointer events for presses of the "Enter" key while `element` is
 * focused.
 */
export const enableKeyboardPress = (
    element: HTMLElement,
    eventOptions: AddEventListenerOptions
) => {
    /**
     * Listeners are scoped to this focus and all released on blur, rather
     * than added per Enter press, so they can't accumulate and fire
     * duplicate pointerup/pointercancel events. See #3935.
     */
    let isKeyPressing = false

    const onEvent = (event: KeyboardEvent) => {
        const isDown = event.type === "keydown"
        const isBlur = event.type === "blur"

        if (isBlur) removeListeners()
        else if (event.key !== "Enter") return

        if (isKeyPressing === isDown || (isDown && isPressing.has(element))) {
            return
        }

        isKeyPressing = isDown
        element.dispatchEvent(
            new PointerEvent(
                "pointer" + (isDown ? "down" : isBlur ? "cancel" : "up"),
                { isPrimary: true, bubbles: true }
            )
        )
    }

    const removeListeners = listen(
        element,
        ["keydown", "keyup", "blur"],
        onEvent,
        eventOptions
    )
}
