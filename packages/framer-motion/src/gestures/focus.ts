import { Feature, addDomEvent } from "motion-dom"
import { pipe } from "motion-utils"

export class FocusGesture extends Feature<Element> {
    mount() {
        const { node } = this
        const element = node.current!

        /**
         * A parent's whileFocus also activates its variant children's. Only
         * end one that this element started.
         */
        let isActive = false
        const setActive = (active: boolean) =>
            node.animationState?.setActive("whileFocus", (isActive = active))

        this.unmount = pipe(
            addDomEvent(element, "focus", () => {
                /**
                 * Only apply whileFocus if the element matches
                 * :focus-visible. A browser that throws because it doesn't
                 * know the selector applies outline styles by default, so
                 * match that behaviour.
                 */
                let isFocusVisible = true
                try {
                    isFocusVisible = element.matches(":focus-visible")
                } catch (e) {}

                isFocusVisible && setActive(true)
            }),
            addDomEvent(element, "blur", () => {
                isActive && setActive(false)
            })
        ) as VoidFunction
    }

    unmount() {}
}
