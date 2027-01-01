import { Feature } from "motion-dom"
import { observeIntersection } from "./observers"

export class InViewFeature extends Feature<Element> {
    private hasEnteredView?: boolean

    private isInView?: boolean

    private stopObserver?: () => void

    private startObserver() {
        this.stopObserver?.()

        const { viewport = {} } = this.node.getProps()
        const { root, margin: rootMargin, amount = "some", once } = viewport

        if (once && this.hasEnteredView) return

        const options = {
            root: root?.current,
            rootMargin,
            threshold:
                typeof amount === "number" ? amount : amount === "all" ? 1 : 0,
        }

        const onIntersectionUpdate = (entry: IntersectionObserverEntry) => {
            const { isIntersecting } = entry

            /**
             * If there's been no change in the viewport state, early return.
             */
            if (!this.isInView === !isIntersecting) return

            this.isInView = isIntersecting

            if (isIntersecting) {
                this.hasEnteredView = true

                /**
                 * Once it has entered, a once element has nothing more to
                 * hear, so stop observing it.
                 */
                once && this.stopObserver?.()
            }

            this.node.animationState?.setActive("whileInView", isIntersecting)

            /**
             * Use the latest committed props rather than the ones in scope
             * when this observer is created
             */
            const { onViewportEnter, onViewportLeave } = this.node.getProps()
            const callback = isIntersecting ? onViewportEnter : onViewportLeave
            callback?.(entry)
        }

        this.stopObserver = observeIntersection(
            this.node.current!,
            options,
            onIntersectionUpdate
        )
    }

    mount() {
        this.startObserver()
    }

    update() {
        const { viewport = {} } = this.node.props
        const { viewport: prevViewport = {} } = this.node.prevProps!

        if (
            viewport.amount !== prevViewport.amount ||
            viewport.margin !== prevViewport.margin ||
            viewport.root !== prevViewport.root
        ) {
            this.startObserver()
        }
    }

    unmount() {
        this.stopObserver?.()
        this.hasEnteredView = this.isInView = false
    }
}
