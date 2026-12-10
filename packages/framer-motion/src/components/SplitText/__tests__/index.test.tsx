import { act, render } from "@testing-library/react"
import { StrictMode, useRef, useState } from "react"
import { SplitText } from ".."
import { useSplitText } from "../use-split-text"

/**
 * JSDOM has no layout, so everything sits on one line. Line breaking is
 * covered by the Playwright tests.
 */
if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as any
}

const flush = () => act(async () => {})

describe("SplitText", () => {
    test("splits its children and calls onSplit", async () => {
        const onSplit = jest.fn()
        const { container } = render(
            <SplitText as="h1" onSplit={onSplit}>
                Hello world
            </SplitText>
        )
        const h1 = container.querySelector("h1")!
        expect(h1.style.visibility).toBe("hidden")

        await flush()

        expect(onSplit).toHaveBeenCalledTimes(1)
        expect(onSplit.mock.calls[0][0].words.length).toBe(2)
        expect(h1.querySelectorAll(".split-char").length).toBe(10)
        expect(h1.style.visibility).toBe("")
    })

    test("passes options and DOM props", async () => {
        const { container } = render(
            <SplitText as="p" mask className="title" id="t" wordClass="w">
                Hello world
            </SplitText>
        )
        await flush()

        const p = container.querySelector("p")!
        expect(p.className).toBe("title")
        expect(p.id).toBe("t")
        expect(p.getAttribute("mask")).toBeNull()
        expect(p.getAttribute("wordclass")).toBeNull()
        expect(p.querySelectorAll(".w").length).toBe(2)
        expect(p.querySelector(".split-line-mask")).not.toBeNull()
    })

    test("re-splits new children without React errors", async () => {
        const onSplit = jest.fn()
        const Test = ({ bold }: { bold: boolean }) => (
            <SplitText onSplit={onSplit}>
                Hello {bold ? <strong>big</strong> : "small"} world
            </SplitText>
        )
        const { container, rerender } = render(<Test bold={false} />)
        await flush()
        expect(container.textContent).toBe("Hello small world")

        rerender(<Test bold />)
        await flush()
        expect(container.querySelector("strong")!.textContent).toBe("big")
        expect(container.textContent).toBe("Hello big world")
        expect(onSplit).toHaveBeenCalledTimes(2)

        rerender(<Test bold={false} />)
        await flush()
        expect(container.querySelector("strong")).toBeNull()
        expect(container.textContent).toBe("Hello small world")
        expect(onSplit).toHaveBeenCalledTimes(3)
    })

    test("doesn't re-split when a parent renders the same children", async () => {
        const onSplit = jest.fn()
        let update: VoidFunction
        const Test = () => {
            const [count, setCount] = useState(0)
            update = () => setCount(count + 1)
            return (
                <SplitText onSplit={onSplit} data-count={count}>
                    Hello <em>world</em>
                </SplitText>
            )
        }
        render(<Test />)
        await flush()
        act(() => update())
        await flush()
        expect(onSplit).toHaveBeenCalledTimes(1)
    })

    test("puts back React's nodes on unmount", async () => {
        const cleanup = jest.fn()
        const Test = ({ show }: { show: boolean }) => (
            <div>
                {show && (
                    <SplitText onSplit={() => cleanup}>
                        Hello <em>world</em>
                    </SplitText>
                )}
            </div>
        )
        const { container, rerender } = render(<Test show />)
        const element = container.firstChild!.firstChild as HTMLElement
        const nodes = Array.from(element.childNodes)
        await flush()
        expect(element.querySelector(".split-word")).not.toBeNull()

        rerender(<Test show={false} />)
        expect(cleanup).toHaveBeenCalledTimes(1)
        nodes.forEach((node, i) => expect(element.childNodes[i]).toBe(node))
    })

    test("splits once in StrictMode", async () => {
        const onSplit = jest.fn()
        const { container } = render(
            <StrictMode>
                <SplitText onSplit={onSplit}>Hello world</SplitText>
            </StrictMode>
        )
        await flush()
        expect(container.querySelectorAll(".split-word").length).toBe(2)
        expect(container.textContent).toBe("Hello world")
    })
})

describe("useSplitText", () => {
    test("splits the ref and reverts on unmount", async () => {
        const onSplit = jest.fn()
        let element: HTMLElement | null = null
        const Test = () => {
            const ref = useRef<HTMLHeadingElement | null>(null)
            useSplitText(ref, onSplit, { mask: true })
            return (
                <h1
                    ref={(el) => {
                        ref.current = el
                        if (el) element = el
                    }}
                    style={{ visibility: "hidden" }}
                >
                    Hello world
                </h1>
            )
        }
        const { unmount } = render(<Test />)
        await flush()

        expect(onSplit).toHaveBeenCalledTimes(1)
        expect(element!.style.visibility).toBe("visible")
        expect(element!.querySelector(".split-line-mask")).not.toBeNull()

        unmount()
        expect(element!.querySelector(".split-word")).toBeNull()
        expect(element!.textContent).toBe("Hello world")
    })
})
