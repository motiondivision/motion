import {
    cloneElement,
    Component,
    ReactElement,
    useContext,
    useInsertionEffect,
    useRef,
} from "react"
import { isHTMLElement } from "../../../utils/is-html-element"
import { MotionConfigContext } from "../../context/MotionConfigContext"
import { isReact19 } from "../../utils/react-version"
import { useComposedRefs } from "../../utils/use-composed-refs"
import { useIsomorphicLayoutEffect } from "../../utils/use-isomorphic-effect"

interface Size {
    width: string
    height: string
    top: number
    left: number
    right: number
    bottom: number
    rect?: DOMRect
    /** The ancestors scrolled when measured, and their scroll offsets. */
    scrolls?: [Element, number, number][]
}

interface PopChildProps {
    children: ReactElement
    isPresent: boolean
    /** Take the child out of the layout as it exits (`popLayout`). */
    pop?: boolean
    anchorX?: "left" | "right"
    anchorY?: "top" | "bottom"
    root?: HTMLElement | ShadowRoot
    /**
     * The outermost motion element with an exit, for a child that can't
     * hold a ref (a function component without `forwardRef`).
     */
    getElement?: () => Element | null | undefined
}

/**
 * The child's element (as a ref object), its size when its exit started
 * and its pop `<style>`: one ref for all of them.
 */
interface PopState {
    current: HTMLElement | null
    size_?: Size
    style_?: HTMLStyleElement | null
}

interface MeasureProps extends PopChildProps {
    element: () => Element | null | undefined
    state: PopState
}

/**
 * Measures the child as it starts exiting, before React changes the DOM.
 * A class component is the only way to read the DOM at that point
 * (`getSnapshotBeforeUpdate`).
 */
class PopChildMeasure extends Component<MeasureProps> {
    getSnapshotBeforeUpdate(prevProps: MeasureProps) {
        const element = this.props.pop && this.props.element()
        if (
            isHTMLElement(element) &&
            prevProps.isPresent &&
            !this.props.isPresent
        ) {
            const parent = element.offsetParent
            const parentWidth = isHTMLElement(parent) ? parent.offsetWidth : 0
            const parentHeight = isHTMLElement(parent) ? parent.offsetHeight : 0
            const { width, height } = getComputedStyle(element)
            const top = element.offsetTop
            const left = element.offsetLeft
            const scrolls: [Element, number, number][] = []
            for (let e = element.parentElement; e; e = e.parentElement) {
                const { scrollLeft, scrollTop } = e
                ;(scrollLeft || scrollTop) &&
                    scrolls.push([e, scrollLeft, scrollTop])
            }
            this.props.state.size_ = {
                width,
                height,
                top,
                left,
                right:
                    parentWidth -
                    (element.offsetWidth || parseFloat(width) || 0) -
                    left,
                bottom:
                    parentHeight -
                    (element.offsetHeight || parseFloat(height) || 0) -
                    top,
                rect: element.getBoundingClientRect(),
                scrolls,
            }
        }
        return null
    }

    componentDidUpdate() {}

    render() {
        return this.props.children
    }
}

/**
 * Corrections waiting to be written, so that every popped element is
 * measured before any is corrected.
 */
const pending: VoidFunction[] = []

const flush = () => {
    const writes = pending.splice(0)
    for (let i = 0; i < writes.length; i++) writes[i]()
}

/**
 * The scale an element is shown at (its own and its ancestors'
 * transforms), on each axis.
 */
const scaleOf = (element: Element | null) => {
    if (
        !isHTMLElement(element) ||
        element === element.ownerDocument.documentElement
    )
        return [1, 1]
    const { width, height } = element.getBoundingClientRect()
    return [
        width / element.offsetWidth || 1,
        height / element.offsetHeight || 1,
    ]
}

/**
 * Whether scrolling `ancestor` moves `element`: not if a fixed element is
 * between them.
 */
const scrollsWith = (element: Element, ancestor: Element) => {
    for (
        let e = element.parentElement;
        e && e !== ancestor;
        e = e.parentElement
    ) {
        if (getComputedStyle(e).position === "fixed") return false
    }
    return true
}

const rule = (id: string, size: Size, x: string, y: string) =>
    `[data-motion-pop-id="${id}"] { position: absolute !important; width: ${
        size.width
    } !important; height: ${size.height} !important; ${x}: ${
        size[x as "left"]
    }px !important; ${y}: ${size[y as "top"]}px !important; }`

/**
 * With `pop`, takes an exiting child out of the layout: pins it with
 * `position: absolute` at its last size and offset, through a `<style>`
 * rule in `root` (default: the element's document head) that carries
 * `MotionConfig`'s `nonce`. If popping moved the offset parent, the offset
 * is corrected. The exiting element also gets `inert`.
 *
 * A hook of `PresenceChild` (`id` is its id) that returns the child to
 * render, so the tree has the same shape whether or not it pops.
 */
export const usePopChild = (
    {
        children,
        isPresent,
        pop,
        anchorX = "left",
        anchorY = "top",
        root,
        getElement,
    }: PopChildProps,
    id: string
) => {
    const state = useRef<PopState>({ current: null }).current
    const element_ = () => state.current || getElement?.()
    const { nonce } = useContext(MotionConfigContext)
    const childProps = children.props as any
    const ref = useComposedRefs(
        state,
        pop && (isReact19() ? childProps.ref : (children as any).ref)
    )

    useInsertionEffect(() => {
        const element = element_()
        const size = state.size_
        if (isPresent || !pop || !isHTMLElement(element) || !size) return

        const doc = element.ownerDocument
        const style = doc.createElement("style")
        if (nonce) style.nonce = nonce
        element.dataset.motionPopId = id
        ;(root || doc.head).appendChild(style)
        style.sheet?.insertRule(rule(id, size, anchorX, anchorY))
        state.style_ = style

        const hadInert = element.hasAttribute("inert")
        if (!hadInert) element.setAttribute("inert", "")

        return () => {
            style.remove()
            state.style_ = null
            delete element.dataset.motionPopId
            if (!hadInert) element.removeAttribute("inert")
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPresent])

    useIsomorphicLayoutEffect(() => {
        const element = element_()
        const size = state.size_
        const style = state.style_
        if (isPresent || !element || !size?.rect || !style) return

        const { left, top } = element.getBoundingClientRect()
        let dx = left - size.rect.left
        let dy = top - size.rect.top
        /**
         * A scroll position clamped as the content shrank moved the content
         * with the element in it: that isn't a move to correct. Scroll
         * offsets are in the scrolled element's own (maybe scaled) space.
         */
        for (const [e, scrollLeft, scrollTop] of size.scrolls!) {
            const sx = e.scrollLeft - scrollLeft
            const sy = e.scrollTop - scrollTop
            if ((sx || sy) && scrollsWith(element, e)) {
                const [x, y] = scaleOf(e)
                dx += sx * x
                dy += sy * y
            }
        }
        /**
         * The offsets are in the offset parent's (maybe scaled) space.
         */
        const [x, y] = scaleOf((element as HTMLElement).offsetParent)
        dx /= x
        dy /= y
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return

        size.left -= dx
        size.right += dx
        size.top -= dy
        size.bottom += dy

        if (!pending.length) queueMicrotask(flush)
        pending.push(() => {
            const sheet = style.sheet
            if (!sheet || !style.isConnected) return
            sheet.deleteRule(0)
            sheet.insertRule(rule(id, size, anchorX, anchorY))
        })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPresent])

    return (
        <PopChildMeasure
            pop={pop}
            isPresent={isPresent}
            element={element_}
            state={state}
        >
            {pop ? cloneElement(children, { ref } as any) : children}
        </PopChildMeasure>
    )
}
