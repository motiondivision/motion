// Ported from packages/framer-motion/src/components/Reorder/__tests__/keyboard.test.tsx
import "../../helpers/preload-features"
import { fireEvent } from "@testing-library/react"
import { act, useState } from "react"
import { motionValue, Reorder } from "motion/react"
import type { ReorderAxis } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

const List = ({
    initial = ["a", "b", "c"],
    axis = "y",
    onReorder,
    dir,
    ...itemProps
}: {
    initial?: string[]
    axis?: ReorderAxis
    onReorder?: (values: string[]) => void
    dir?: "rtl"
    [key: string]: any
}) => {
    const [items, setItems] = useState(initial)

    return (
        <Reorder.Group
            axis={axis}
            values={items}
            style={dir ? { direction: dir } : undefined}
            onReorder={(newOrder) => {
                onReorder?.(newOrder)
                setItems(newOrder)
            }}
        >
            {items.map((item) => (
                <Reorder.Item
                    key={item}
                    value={item}
                    data-testid={item}
                    whileDrag={{ opacity: 0.5 }}
                    {...itemProps}
                >
                    {item}
                    <input data-testid={`${item}-input`} />
                </Reorder.Item>
            ))}
        </Reorder.Group>
    )
}

const focused = () => document.activeElement?.getAttribute("data-testid")

const order = (container: HTMLElement) =>
    Array.from(container.querySelectorAll("li")).map((li) =>
        li.getAttribute("data-testid")
    )

/**
 * Returns whether the key was left to the browser (not prevented).
 */
const press = (element: Element, key: string, init: object = {}) => {
    let result = true
    act(() => {
        result = fireEvent.keyDown(element, { key, ...init })
    })
    return result
}

describe("Reorder keyboard", () => {
    it("puts one item in the tab order, the first until one is focused", () => {
        const { container, getByTestId } = render(<List />)
        const tabIndexes = () =>
            Array.from(container.querySelectorAll("li")).map(
                (li) => li.tabIndex
            )
        expect(tabIndexes()).toEqual([0, -1, -1])

        act(() => getByTestId("c").focus())
        expect(tabIndexes()).toEqual([-1, -1, 0])

        // Focus inside an item makes it the one in the tab order
        act(() => getByTestId("b-input").focus())
        expect(tabIndexes()).toEqual([-1, 0, -1])
    })

    it("lets items override tabIndex", () => {
        const { container } = render(
            <Reorder.Group values={["a"]} onReorder={() => {}}>
                <Reorder.Item value="a" tabIndex={-1} />
            </Reorder.Group>
        )
        expect(container.querySelector("li")!.tabIndex).toBe(-1)
    })

    it("makes the first rendered item the tab stop", () => {
        const Group = ({ values }: { values: string[] }) => (
            <Reorder.Group values={values} onReorder={() => {}}>
                <Reorder.Item value="b" data-testid="b" />
                <Reorder.Item value="c" data-testid="c" />
                <Reorder.Item value="new" data-testid="new" />
            </Reorder.Group>
        )
        // "a" isn't rendered (e.g. virtualized), and "new" isn't in values
        const { getByTestId, rerender } = render(
            <Group values={["a", "b", "c"]} />
        )
        expect(getByTestId("b").tabIndex).toBe(0)
        expect(getByTestId("c").tabIndex).toBe(-1)
        expect(getByTestId("new").tabIndex).toBe(0)

        // The focused item stays the tab stop until it's unrendered
        act(() => getByTestId("c").focus())
        rerender(<Group values={["a", "b", "c", "new"]} />)
        expect(getByTestId("b").tabIndex).toBe(-1)
        expect(getByTestId("c").tabIndex).toBe(0)
        expect(getByTestId("new").tabIndex).toBe(-1)
    })

    it("moves the tab stop on when its item is unrendered below the group", () => {
        let setShown: (shown: string[]) => void
        const Items = () => {
            const [shown, set] = useState(["a", "b", "c"])
            setShown = set
            return (
                <>
                    {shown.map((value) => (
                        <Reorder.Item
                            key={value}
                            value={value}
                            data-testid={value}
                        />
                    ))}
                </>
            )
        }
        const { getByTestId } = render(
            <Reorder.Group values={["a", "b", "c"]} onReorder={() => {}}>
                <Items />
            </Reorder.Group>
        )
        expect(getByTestId("a").tabIndex).toBe(0)

        act(() => setShown(["b", "c"]))
        expect(getByTestId("b").tabIndex).toBe(0)
    })

    it("keeps the tab stop when an item outside values is focused", () => {
        const { getByTestId } = render(
            <Reorder.Group values={["a", "b"]} onReorder={() => {}}>
                <Reorder.Item value="a" data-testid="a" />
                <Reorder.Item value="b" data-testid="b" />
                <Reorder.Item value="new" data-testid="new" />
            </Reorder.Group>
        )
        act(() => getByTestId("b").focus())
        act(() => getByTestId("new").focus())
        expect(getByTestId("a").tabIndex).toBe(-1)
        expect(getByTestId("b").tabIndex).toBe(0)
    })

    it("moves focus past values that aren't rendered", () => {
        const Group = ({ shown }: { shown: string[] }) => (
            <Reorder.Group values={["a", "b", "c"]} onReorder={() => {}}>
                {shown.map((value) => (
                    <Reorder.Item
                        key={value}
                        value={value}
                        data-testid={value}
                    />
                ))}
            </Reorder.Group>
        )
        const { getByTestId, rerender } = render(
            <Group shown={["a", "b", "c"]} />
        )
        // b has been measured, then unrendered
        rerender(<Group shown={["a", "c"]} />)
        act(() => getByTestId("a").focus())
        press(getByTestId("a"), "ArrowDown")
        expect(focused()).toBe("c")
    })

    it("moves focus with arrows until an item is grabbed", () => {
        const onReorder = vi.fn()
        const { getByTestId } = render(<List onReorder={onReorder} />)
        act(() => getByTestId("a").focus())

        expect(press(getByTestId("a"), "ArrowDown")).toBe(false)
        expect(focused()).toBe("b")
        expect(getByTestId("b").tabIndex).toBe(0)
        expect(getByTestId("a").tabIndex).toBe(-1)

        press(getByTestId("b"), "ArrowDown")
        expect(focused()).toBe("c")
        // Nothing past the end, and arrows across the axis are the browser's
        expect(press(getByTestId("c"), "ArrowDown")).toBe(false)
        expect(focused()).toBe("c")
        expect(press(getByTestId("c"), "ArrowLeft")).toBe(true)

        press(getByTestId("c"), "ArrowUp")
        expect(focused()).toBe("b")
        expect(onReorder).not.toBeCalled()
    })

    it("restores the order from the latest grab", () => {
        const { container, getByTestId } = render(<List />)
        const a = getByTestId("a")

        press(a, " ")
        press(a, "ArrowDown")
        press(a, " ")
        press(a, " ")
        press(a, "ArrowDown")
        expect(order(container)).toEqual(["b", "c", "a"])

        press(a, "Escape")
        expect(order(container)).toEqual(["b", "a", "c"])
    })

    it("leaves Escape to the browser when nothing is grabbed", () => {
        const { getByTestId } = render(<List />)
        expect(press(getByTestId("a"), "Escape")).toBe(true)
    })

    it("does nothing past either end", () => {
        const onReorder = vi.fn()
        const { getByTestId } = render(<List onReorder={onReorder} />)

        press(getByTestId("a"), " ")
        press(getByTestId("a"), "ArrowUp")
        press(getByTestId("c"), " ")
        press(getByTestId("c"), "ArrowDown")
        expect(onReorder).not.toBeCalled()
    })

    it("moves with left and right on the x axis", () => {
        const { container, getByTestId } = render(<List axis="x" />)
        const a = getByTestId("a")

        press(a, " ")
        press(a, "ArrowRight")
        expect(order(container)).toEqual(["b", "a", "c"])

        expect(press(a, "ArrowDown")).toBe(true)
        expect(order(container)).toEqual(["b", "a", "c"])

        press(a, "ArrowLeft")
        expect(order(container)).toEqual(["a", "b", "c"])
    })

    it("flips left and right in RTL", () => {
        const { container, getByTestId } = render(<List axis="x" dir="rtl" />)

        press(getByTestId("a"), " ")
        press(getByTestId("a"), "ArrowLeft")
        expect(order(container)).toEqual(["b", "a", "c"])
    })

    it("accepts every arrow on the xy axis", () => {
        const { container, getByTestId } = render(<List axis="xy" />)
        const a = getByTestId("a")

        press(a, " ")
        press(a, "ArrowRight")
        expect(order(container)).toEqual(["b", "a", "c"])
        press(a, "ArrowDown")
        expect(order(container)).toEqual(["b", "c", "a"])
        press(a, "ArrowUp")
        expect(order(container)).toEqual(["b", "a", "c"])
        press(a, "ArrowLeft")
        expect(order(container)).toEqual(["a", "b", "c"])
    })

    it("moves up and down by row in a grid", async () => {
        /**
         * Lay the items out three to a row, 100px squares, by their place
         * in the DOM, as a CSS grid would.
         */
        const spy = vi
            .spyOn(HTMLElement.prototype, "getBoundingClientRect")
            .mockImplementation(function (this: HTMLElement) {
                const i = Array.from(
                    this.parentElement?.children || []
                ).indexOf(this)
                const x = (i % 3) * 100
                const y = Math.floor(i / 3) * 100
                return {
                    x,
                    y,
                    left: x,
                    top: y,
                    right: x + 100,
                    bottom: y + 100,
                    width: 100,
                    height: 100,
                } as DOMRect
            })

        try {
            const { container, getByTestId } = render(
                <List
                    axis="xy"
                    initial={["a", "b", "c", "d", "e", "f", "g", "h"]}
                />
            )
            const e = getByTestId("e")
            press(e, " ")

            /**
             * a b c
             * d e f
             * g h
             */
            const steps: [string, string][] = [
                // Up takes b's slot above, not d's beside
                ["ArrowUp", "aebcdfgh"],
                // Nothing above the first row
                ["ArrowUp", "aebcdfgh"],
                ["ArrowDown", "abcdefgh"],
                // Into the short last row, by the column it's nearest
                ["ArrowDown", "abcdfghe"],
                // Nothing below the last row
                ["ArrowDown", "abcdfghe"],
                // Left and Right still move one place
                ["ArrowLeft", "abcdfgeh"],
                ["ArrowUp", "abcedfgh"],
            ]

            for (const [key, expected] of steps) {
                // Items are measured after each move, before the next key
                await nextFrame()
                press(e, key)
                expect(order(container).join("")).toBe(expected)
            }

            // Dropped, the arrows move focus the same way
            press(e, " ")
            await nextFrame()
            act(() => e.focus())
            // a b c
            // e d f
            // g h
            press(e, "ArrowUp")
            expect(focused()).toBe("a")
            press(getByTestId("a"), "ArrowDown")
            expect(focused()).toBe("e")
            press(e, "ArrowDown")
            expect(focused()).toBe("g")
        } finally {
            spy.mockRestore()
        }
    })

    it("moves focus, or the grabbed item, to either end with Home and End", () => {
        const onReorder = vi.fn()
        const { container, getByTestId } = render(
            <List initial={["a", "b", "c", "d"]} onReorder={onReorder} />
        )
        const b = getByTestId("b")
        act(() => b.focus())

        expect(press(b, "End")).toBe(false)
        expect(focused()).toBe("d")
        press(getByTestId("d"), "Home")
        expect(focused()).toBe("a")
        expect(onReorder).not.toBeCalled()

        act(() => b.focus())
        press(b, " ")
        expect(press(b, "End")).toBe(false)
        expect(order(container).join("")).toBe("acdb")
        press(b, "Home")
        expect(order(container).join("")).toBe("bacd")
        // Already there
        press(b, "Home")
        expect(onReorder).toBeCalledTimes(2)
        expect(focused()).toBe("b")
    })

    it("uses Home and End on every axis", () => {
        const { container, getByTestId } = render(<List axis="x" />)
        const a = getByTestId("a")
        act(() => a.focus())
        press(a, " ")
        press(a, "End")
        expect(order(container).join("")).toBe("bca")
    })

    it("skips and keeps unrendered values in place", () => {
        const onReorder = vi.fn()
        const Group = ({ values }: { values: string[] }) => (
            <Reorder.Group values={values} onReorder={onReorder}>
                <Reorder.Item value="a" data-testid="a" />
                <Reorder.Item value="b" data-testid="b" />
            </Reorder.Group>
        )
        const { getByTestId, rerender } = render(
            <Group values={["a", "hidden", "b"]} />
        )

        press(getByTestId("a"), " ")
        press(getByTestId("a"), "ArrowDown")
        // As with drag, "a" and "b" swap slots and "hidden" keeps its own
        expect(onReorder).toHaveBeenLastCalledWith(["b", "hidden", "a"], "a")

        // The app has since moved "hidden" too: cancelling only restores
        // the rendered items, into the slots they now hold
        rerender(<Group values={["hidden", "b", "a"]} />)
        press(getByTestId("a"), "Escape")
        expect(onReorder).toHaveBeenLastCalledWith(["hidden", "a", "b"], "a")
    })

    it("cancelling keeps values added since the grab in their slots", () => {
        const onReorder = vi.fn()
        const Group = ({ values }: { values: string[] }) => (
            <Reorder.Group values={values} onReorder={onReorder}>
                {values.map((value) => (
                    <Reorder.Item
                        key={value}
                        value={value}
                        data-testid={value}
                    />
                ))}
            </Reorder.Group>
        )
        const { getByTestId, rerender } = render(
            <Group values={["a", "b", "c"]} />
        )

        press(getByTestId("b"), " ")
        rerender(<Group values={["new", "a", "b", "c", "end"]} />)
        press(getByTestId("b"), "ArrowDown")
        expect(onReorder).toHaveBeenLastCalledWith(
            ["new", "a", "c", "b", "end"],
            "b"
        )

        rerender(<Group values={["new", "a", "c", "b", "end"]} />)
        press(getByTestId("b"), "Escape")
        expect(onReorder).toHaveBeenLastCalledWith(
            ["new", "a", "b", "c", "end"],
            "b"
        )
    })

    it("applies whileDrag while grabbed", async () => {
        const opacity = motionValue(1)
        const { getByTestId } = render(
            <List
                whileDrag={{ opacity: 0.5 }}
                transition={{ type: false }}
                style={{ opacity }}
                initial={["a"]}
            />
        )
        const a = getByTestId("a")

        press(a, " ")
        await nextFrame()
        expect(opacity.get()).toBe(0.5)

        press(a, " ")
        await nextFrame()
        expect(opacity.get()).toBe(1)

        press(a, " ")
        await nextFrame()
        expect(opacity.get()).toBe(0.5)

        act(() => a.focus())
        act(() => a.blur())
        await nextFrame()
        expect(opacity.get()).toBe(1)
    })

    it("doesn't fire drag callbacks for keyboard grabs", () => {
        const onDragStart = vi.fn()
        const onDragEnd = vi.fn()
        const { getByTestId } = render(
            <List onDragStart={onDragStart} onDragEnd={onDragEnd} />
        )
        const a = getByTestId("a")

        press(a, " ")
        press(a, "ArrowDown")
        press(a, " ")
        expect(onDragStart).not.toBeCalled()
        expect(onDragEnd).not.toBeCalled()
    })
})
