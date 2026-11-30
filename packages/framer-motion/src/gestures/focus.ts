import {
    Feature,
    addDomEvent,
    setGestureActive,
    stopGestureFunctions,
} from "motion-dom"
import { pipe } from "motion-utils"

export class FocusGesture extends Feature<Element> {
    private isActive?: boolean

    onFocus() {
        let isFocusVisible = false

        /**
         * If this element doesn't match focus-visible then don't
         * apply whileHover. But, if matches throws that focus-visible
         * is not a valid selector then in that browser outline styles will be applied
         * to the element by default and we want to match that behaviour with whileFocus.
         */
        try {
            isFocusVisible = this.node.current!.matches(":focus-visible")
        } catch (e) {
            isFocusVisible = true
        }

        if (!isFocusVisible || !this.node.animationState) return

        setGestureActive(this.node, "whileFocus", true)
        this.isActive = true
    }

    onBlur() {
        if (!this.isActive || !this.node.animationState) return
        setGestureActive(this.node, "whileFocus", false)
        this.isActive = false
    }

    mount() {
        this.unmount = pipe(
            addDomEvent(this.node.current!, "focus", () => this.onFocus()),
            addDomEvent(this.node.current!, "blur", () => this.onBlur()),
            () => stopGestureFunctions(this.node)
        ) as VoidFunction
    }

    unmount() {}
}
