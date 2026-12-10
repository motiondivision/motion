"use client"

import {
    splitText,
    type SplitTextCallback,
    type SplitTextOptions,
    type SplitTextResult,
} from "motion-dom"
import {
    Component,
    createElement,
    createRef,
    type ElementType,
    type HTMLAttributes,
    type ReactNode,
} from "react"

export interface SplitTextProps
    extends SplitTextOptions,
        HTMLAttributes<HTMLElement> {
    /**
     * The element to render. Default: `"div"`.
     */
    as?: ElementType

    /**
     * Called with each split. Return an animation, or a function to run
     * before the next split. While set, the element stays hidden until the
     * first split.
     */
    onSplit?: SplitTextCallback

    children?: ReactNode
}

const optionKeys = [
    "splitBy",
    "preserveHyphens",
    "mask",
    "charClass",
    "wordClass",
    "lineClass",
] as const

/**
 * Whether two sets of children render the same DOM. Functions, like
 * event handlers, are treated as equal.
 */
const same = (a: any, b: any): boolean =>
    a === b ||
    (typeof a === "function" && typeof b === "function") ||
    (a &&
        b &&
        typeof a === "object" &&
        typeof b === "object" &&
        (Array.isArray(a)
            ? Array.isArray(b) &&
              a.length === b.length &&
              a.every((child, i) => same(child, b[i]))
            : a.type === b.type &&
              a.key === b.key &&
              Object.keys({ ...a.props, ...b.props }).every((key) =>
                  same(a.props?.[key], b.props?.[key])
              )))

/**
 * Renders an element and splits its text into chars, words and lines once
 * fonts have loaded. It splits again when its width changes or a font
 * loads.
 *
 * The split moves React's DOM nodes out of the element. They are put back
 * before React changes them and on unmount, so React keeps working with
 * the nodes it owns. Children should be text and inline elements.
 *
 * ```jsx
 * <SplitText
 *     as="h1"
 *     mask
 *     onSplit={({ lines }) =>
 *         animate(lines, { y: ["100%", 0] }, { delay: stagger(0.1) })
 *     }
 * >
 *     Hello world
 * </SplitText>
 * ```
 */
export class SplitText extends Component<SplitTextProps, { ready?: boolean }> {
    state: { ready?: boolean } = {}

    private ref = createRef<HTMLElement>()

    private result?: SplitTextResult

    private mounted = false

    private split() {
        const element = this.ref.current
        if (!element || this.result) return

        const options: SplitTextOptions = {}
        for (const key of optionKeys) (options as any)[key] = this.props[key]

        this.result = splitText(
            element,
            (result) => this.props.onSplit?.(result),
            options
        )
    }

    componentDidMount() {
        this.mounted = true
        Promise.resolve(document.fonts?.ready).then(() => {
            if (!this.mounted) return
            this.split()
            this.setState({ ready: true })
        })
    }

    /**
     * Runs before React changes the DOM, so put React's nodes back first.
     */
    getSnapshotBeforeUpdate(prev: SplitTextProps) {
        if (
            !same(prev.children, this.props.children) ||
            optionKeys.some((key) => prev[key] !== this.props[key])
        ) {
            this.result?.revert()
            this.result = undefined
        }
        return null
    }

    componentDidUpdate() {
        this.state.ready && this.split()
    }

    componentWillUnmount() {
        this.mounted = false
        this.result?.revert()
        this.result = undefined
    }

    render() {
        const { as = "div", onSplit, style, ...props } = this.props
        for (const key of optionKeys) delete props[key]

        return createElement(as, {
            ...props,
            ref: this.ref,
            style:
                onSplit && !this.state.ready
                    ? { ...style, visibility: "hidden" }
                    : style,
        })
    }
}
