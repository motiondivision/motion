import { addStyleValue, readStyleValue } from "../../effects/style"
import { layoutProjection } from "../../gestures/drag/projection"
import { MotionNode } from "../../node/MotionNode"
import type { MotionValue } from "../../value"
import type { IProjectionNode } from "../../projection/node/types"
import { measureViewportBox } from "../../projection/utils/measure-viewport-box"
import { defaultTransformValue } from "../dom/parse-transform"
import { transformProps } from "../utils/keys-transform"
import {
    hasReducedMotionListener,
    initPrefersReducedMotion,
    prefersReducedMotion,
} from "../utils/reduced-motion"

/**
 * The node of an HTML element that `animateLayout()` or `drag()` is given
 * and that has no motion component. It has
 * the parts of a VisualElement that a projection node and drag controls
 * use, without props, variants or features.
 */
export class HTMLNode extends MotionNode<HTMLElement> {
    projection?: IProjectionNode

    props = {}

    options = {}

    shouldReduceMotion: boolean | null

    bind = addStyleValue

    constructor(element: HTMLElement) {
        super()
        this.current = element
        hasReducedMotionListener.current || initPrefersReducedMotion()
        this.shouldReduceMotion = prefersReducedMotion.current
    }

    /**
     * While the node has a projection node or a drag, the element's
     * computed transform is the one this node renders, and values can't
     * all be told apart in a matrix. One the node has no value for is its
     * default. Otherwise it's read from the element.
     */
    read = (element: HTMLElement, key: string) =>
        transformProps.has(key) &&
        (this.projection || layoutProjection.dragged.has(element))
            ? defaultTransformValue(key)
            : readStyleValue(element, key)

    measureViewportBox() {
        return measureViewportBox(this.current!)
    }

    setStaticValue(key: string, value: string | number) {
        this.latestValues[key] = value
    }

    /**
     * The element already shows the values it's given, so binding them
     * writes nothing.
     */
    protected bindValue(name: string, value?: MotionValue) {
        this.isSilent = true
        super.bindValue(name, value)
        this.isSilent = false
    }

    /**
     * A projection node sets latest values that have no motion value.
     * They're bound when they're first rendered.
     */
    protected queueAll(test?: (name: string) => boolean) {
        if (!test) {
            for (const key in this.latestValues) {
                this.bindings[key] || this.bindValue(key)
            }
        }

        super.queueAll(test)
    }

    scheduleRender = () => {
        this.requestFlush()
        this.isAllPending = true
    }

    isProjectionPending?: boolean

    /**
     * Projection styles are written over the values, after any of them
     * is written.
     */
    flush() {
        this.projection?.prepareFlush(this)
        super.flush()
        this.projection?.applyProjectionStyles(this.current!.style)
    }

    getTransformPagePoint() {}

    getDefaultTransition() {}

    notify() {}
}
