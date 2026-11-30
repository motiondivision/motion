import {
    Feature,
    press,
    stopGestureFunctions,
    type PointerEventOptions,
    type VisualElement,
} from "motion-dom"
import { pipe } from "motion-utils"
import { handleGestureEvent } from "./hover"

function handlePressEvent(
    node: VisualElement<Element>,
    event: PointerEvent,
    lifecycle: "Start" | "" | "Cancel",
    isRepeat?: boolean
) {
    if (node.current instanceof HTMLButtonElement && node.current.disabled) {
        return
    }

    handleGestureEvent(node, event, "Tap", lifecycle, isRepeat)
}

export class PressGesture extends Feature<Element> {
    /**
     * press() reads its options on each press, so this object is kept
     * and updated in place when props change.
     */
    private options: PointerEventOptions = {}

    mount() {
        const { current } = this.node
        if (!current) return

        this.update()

        this.unmount = pipe(
            press(
                current,
                (_element, startEvent) => {
                    handlePressEvent(this.node, startEvent, "Start")

                    return {
                        onComplete: (endEvent, { success }) =>
                            handlePressEvent(
                                this.node,
                                endEvent,
                                success ? "" : "Cancel"
                            ),
                        onRepeat: () =>
                            handlePressEvent(this.node, startEvent, "", true),
                    }
                },
                this.options
            ),
            () => stopGestureFunctions(this.node)
        ) as VoidFunction
    }

    update() {
        const { options, node } = this
        const { globalTapTarget, propagate, tap } = node.props

        for (const key in options) delete options[key as "count"]

        Object.assign(options, tap, {
            useGlobalTarget: globalTapTarget,
            stopPropagation: propagate?.tap === false,
        })
    }

    unmount() {}
}
