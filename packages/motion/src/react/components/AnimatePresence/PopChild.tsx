import {
    cloneElement,
    Component,
    MutableRefObject,
    ReactElement,
    useContext,
    useId,
    useInsertionEffect,
    useLayoutEffect,
    useRef,
} from "react"
import { isHTMLElement } from "../../../utils/is-html-element"
import { MotionConfigContext } from "../../context/MotionConfigContext"
import { isReact19 } from "../../utils/react-version"
import { useComposedRefs } from "../../utils/use-composed-refs"

interface Size {
    width: string
    height: string
    top: number
    left: number
    right: number
    bottom: number
    rect?: DOMRect
}

interface PopChildProps {
    children: ReactElement
    isPresent: boolean
    anchorX?: "left" | "right"
    anchorY?: "top" | "bottom"
    root?: HTMLElement | ShadowRoot
    /**
     * The outermost motion element with an exit, for a child that can't
     * hold a ref (a function component without `forwardRef`).
     */
    getElement?: () => Element | null | undefined
}

interface MeasureProps extends PopChildProps {
    element: () => Element | null | undefined
    sizeRef: MutableRefObject<Size | null>
}

/**
 * Measures the child as it starts exiting, before React changes the DOM.
 * A class component is the only way to read the DOM at that point
 * (`getSnapshotBeforeUpdate`).
 */
class PopChildMeasure extends Component<MeasureProps> {
    getSnapshotBeforeUpdate(prevProps: MeasureProps) {
        const element = this.props.element()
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
            this.props.sizeRef.current = {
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

const rule = (id: string, size: Size, x: string, y: string) =>
    `[data-motion-pop-id="${id}"] { position: absolute !important; width: ${
        size.width
    } !important; height: ${size.height} !important; ${x}: ${
        size[x as "left"]
    }px !important; ${y}: ${size[y as "top"]}px !important; }`

/**
 * Takes an exiting child out of the layout: pins it with
 * `position: absolute` at its last size and offset, through a `<style>`
 * rule in `root` (default: the element's document head) that carries
 * `MotionConfig`'s `nonce`. If popping moved the offset parent, the offset
 * is corrected. The exiting element also gets `inert`.
 */
export const PopChild = ({
    children,
    isPresent,
    anchorX = "left",
    anchorY = "top",
    root,
    getElement,
}: PopChildProps) => {
    const id = useId()
    const childRef = useRef<HTMLElement | null>(null)
    const element_ = () => childRef.current || getElement?.()
    const sizeRef = useRef<Size | null>(null)
    const styleRef = useRef<HTMLStyleElement | null>(null)
    const { nonce } = useContext(MotionConfigContext)
    const childProps = children.props as any
    const ref = useComposedRefs(
        childRef,
        isReact19() ? childProps.ref : (children as any).ref
    )

    useInsertionEffect(() => {
        const element = element_()
        const size = sizeRef.current
        if (isPresent || !isHTMLElement(element) || !size) return

        const doc = element.ownerDocument
        const style = doc.createElement("style")
        if (nonce) style.nonce = nonce
        element.dataset.motionPopId = id
        ;(root || doc.head).appendChild(style)
        style.sheet?.insertRule(rule(id, size, anchorX, anchorY))
        styleRef.current = style

        const hadInert = element.hasAttribute("inert")
        if (!hadInert) element.setAttribute("inert", "")

        return () => {
            style.remove()
            styleRef.current = null
            delete element.dataset.motionPopId
            if (!hadInert) element.removeAttribute("inert")
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPresent])

    useLayoutEffect(() => {
        const element = element_()
        const size = sizeRef.current
        const style = styleRef.current
        if (isPresent || !element || !size?.rect || !style) return

        const { left, top } = element.getBoundingClientRect()
        const dx = left - size.rect.left
        const dy = top - size.rect.top
        if (!dx && !dy) return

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
            isPresent={isPresent}
            element={element_}
            sizeRef={sizeRef}
        >
            {cloneElement(children, { ref } as any)}
        </PopChildMeasure>
    )
}
