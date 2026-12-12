// Ported from packages/framer-motion/src/components/Reorder/__tests__/board.test.tsx
import "../../helpers/preload-features"
import type { Mock, MockInstance, Mocked, MockedFunction } from "vitest"
import { fireEvent } from "@testing-library/react"
import { act, useContext, useState } from "react"
import { Reorder, Reorder as ReorderM, domMax, LazyMotion } from "motion/react"
import type { ReorderAxis } from "motion/react"
import { nextFrame } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

/**
 * JSDOM has no layout. Each group (ul) is a 100x300 column, 200px apart,
 * and each item (li) a 100x50 row in it, offset by its translate. Boxes are
 * derived from the DOM, so they follow React's commits and Motion's
 * renders like real layout would.
 */
function box(left: number, top: number, width: number, height: number) {
    return {
        x: left,
        y: top,
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        toJSON() {},
    } as DOMRect
}

function translate({ transform }: CSSStyleDeclaration) {
    let x = 0
    let y = 0
    transform.replace(
        /translate(X|Y|3d)\((-?[\d.]+)px(?:, (-?[\d.]+)px)?/g,
        (_, type, a, b) => {
            if (type === "Y") y += parseFloat(a)
            else x += parseFloat(a)
            if (type === "3d") y += parseFloat(b)
            return ""
        }
    )
    return { x, y }
}

function rect(this: HTMLElement): DOMRect {
    const group = this.closest("ul")
    // Or hidden, like display: none
    if (!group || this.closest("[hidden]")) return box(0, 0, 0, 0)

    // Or, with data-stacked, groups 350px apart down the page
    const order = Array.from(document.querySelectorAll("ul")).indexOf(group)
    const [left, top] = group.hasAttribute("data-stacked")
        ? [0, order * 350]
        : [order * 200, 0]
    if (this === group) return box(left, top, 100, 300)

    const { x, y } = translate(this.style)
    const index = Array.from(group.children).indexOf(this)
    return box(left + x, top + index * 50 + y, 100, 50)
}

/**
 * Elements under a point, topmost first: a moved (dragged) item is drawn
 * above other items, which are drawn above their groups.
 */
function elementsFromPoint(x: number, y: number) {
    const isUnder = (element: Element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect()
        return x >= left && x < right && y >= top && y < bottom
    }
    const isMoved = (element: Element) =>
        translate((element as HTMLElement).style).x ||
        translate((element as HTMLElement).style).y
            ? 0
            : 1
    const items = Array.from(document.querySelectorAll("li"))
        .filter(isUnder)
        .sort((a, b) => isMoved(a) - isMoved(b))
    const groups = Array.from(document.querySelectorAll("ul")).filter(isUnder)

    return [...items, ...groups, document.body]
}

let restoreRect: MockInstance

beforeEach(() => {
    restoreRect = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(rect)
    document.elementsFromPoint = elementsFromPoint
})

afterEach(() => {
    // End any gesture a failed test left open, releasing its drag lock
    act(() => pointer("pointerup", document.body, 0, 0))
    restoreRect.mockRestore()
    delete (document as any).elementsFromPoint
})

/**
 * Pointer events at page (and, with no scroll, client) coordinates.
 */
function pointer(type: string, target: Element, x: number, y: number) {
    const event = new PointerEvent(type, {
        isPrimary: true,
        bubbles: true,
    } as PointerEventInit)
    Object.assign(event, { pageX: x, pageY: y, clientX: x, clientY: y })
    fireEvent(target, event)
}

/**
 * Press an item at its centre, then move the pointer by an offset from
 * there, a frame at a time.
 */
function drag(element: HTMLElement) {
    const { left, top } = element.getBoundingClientRect()
    const start = { x: left + 50, y: top + 25 }
    const latest = { ...start }

    act(() => pointer("pointerdown", element, start.x, start.y))

    const controls = {
        to: async (x: number, y: number) => {
            latest.x = start.x + x
            latest.y = start.y + y
            await act(async () => {
                pointer("pointermove", document.body, latest.x, latest.y)
                await nextFrame()
            })
            return controls
        },
        end: async () => {
            await act(async () => {
                pointer("pointerup", document.body, latest.x, latest.y)
                await nextFrame()
            })
        },
    }

    return controls
}

type Lists = Record<string, string[]>

interface BoardProps {
    initial: Lists
    axis?: ReorderAxis
    onReorder?: (id: string, order: string[], moved: string) => void
    reject?: (id: string) => boolean
    canMove?: (value: string, from: string[], to: string[]) => boolean
    namespace?: typeof Reorder
    /**
     * A group to hide, like display: none
     */
    hidden?: string
    /**
     * Stack the groups down the page, rather than side by side
     */
    stacked?: boolean
    [key: string]: any
}

/**
 * Sets the latest rendered Board's lists, as its app would.
 */
let setBoardLists: (update: (latest: Lists) => Lists) => void

function Board({
    initial,
    axis = "y",
    onReorder,
    reject,
    canMove,
    hidden,
    stacked,
    namespace: R = Reorder,
    ...itemProps
}: BoardProps) {
    const [lists, setLists] = useState(initial)
    setBoardLists = setLists

    return (
        <R.Board canMove={canMove}>
            {Object.keys(lists).map((id) => (
                <R.Group
                    key={id}
                    axis={axis}
                    hidden={id === hidden}
                    data-stacked={stacked || undefined}
                    data-testid={id}
                    values={lists[id]}
                    onReorder={(order: string[], moved: string) => {
                        onReorder?.(id, order, moved)
                        if (reject?.(id)) return
                        setLists((latest) => ({ ...latest, [id]: order }))
                    }}
                >
                    {lists[id].map((value) => (
                        <R.Item
                            key={value}
                            value={value}
                            data-testid={value}
                            {...itemProps}
                        >
                            {value}
                        </R.Item>
                    ))}
                </R.Group>
            ))}
        </R.Board>
    )
}

const lists = (container: HTMLElement) =>
    Object.fromEntries(
        Array.from(container.querySelectorAll("ul")).map((group) => [
            group.dataset.testid,
            Array.from(group.children).map(
                (item) => (item as HTMLElement).dataset.testid
            ),
        ])
    )

describe("Reorder.Board", () => {
    it("moves an item into the group its centre is dragged over", async () => {
        const onReorder = vi.fn()
        const { container, getByTestId } = render(
            <Board
                initial={{ A: ["a", "b"], B: ["c", "d"] }}
                onReorder={onReorder}
            />
        )

        // Between the groups: nothing moves
        const gesture = await drag(getByTestId("a")).to(100, 10)
        expect(onReorder).not.toBeCalled()

        // The centre of "a" is now at y=65 over B, past "c" (25) and
        // before "d" (75)
        await gesture.to(200, 40)
        expect(onReorder).toBeCalledTimes(2)
        expect(onReorder).toBeCalledWith("A", ["b"], "a")
        expect(onReorder).toBeCalledWith("B", ["c", "a", "d"], "a")
        expect(lists(container)).toEqual({ A: ["b"], B: ["c", "a", "d"] })

        await gesture.end()
    })

    it("appends past the last item, and into an empty group", async () => {
        const { container, getByTestId } = render(
            <Board initial={{ A: ["a", "b"], B: ["c"], C: [] }} />
        )

        const gesture = await drag(getByTestId("a")).to(200, 100)
        expect(lists(container)).toEqual({ A: ["b"], B: ["c", "a"], C: [] })

        await gesture.to(400, 100)
        expect(lists(container)).toEqual({ A: ["b"], B: ["c"], C: ["a"] })

        await gesture.end()
    })

    it("moves the item back to a group it came from", async () => {
        const { container, getByTestId } = render(
            <Board initial={{ A: ["a", "b"], B: ["c", "d"] }} />
        )

        const gesture = await drag(getByTestId("a")).to(200, 0)
        expect(lists(container)).toEqual({ A: ["b"], B: ["a", "c", "d"] })

        await gesture.to(0, 0)
        expect(lists(container)).toEqual({ A: ["a", "b"], B: ["c", "d"] })

        await gesture.end()
    })

    it("works with Reorder from the m entry in LazyMotion", async () => {
        const { container, getByTestId } = render(
            <LazyMotion features={domMax}>
                <Board
                    initial={{ A: ["a", "b"], B: ["c", "d"] }}
                    namespace={ReorderM as typeof Reorder}
                />
            </LazyMotion>
        )

        const gesture = await drag(getByTestId("a")).to(200, 40)
        expect(lists(container)).toEqual({ A: ["b"], B: ["c", "a", "d"] })
        await gesture.end()
    })

    it("scrolls the container around the groups across them, rather than the item's column", async () => {
        function ScrollingBoard() {
            const [lists, setLists] = useState<Lists>({
                A: ["a"],
                B: ["b"],
                C: [],
            })

            return (
                <Reorder.Board>
                    <div data-testid="board">
                        {Object.keys(lists).map((id) => (
                            <div key={id} data-testid={`${id}-column`}>
                                <Reorder.Group
                                    axis="y"
                                    data-testid={id}
                                    values={lists[id]}
                                    onReorder={(order) =>
                                        setLists((latest) => ({
                                            ...latest,
                                            [id]: order,
                                        }))
                                    }
                                >
                                    {lists[id].map((value) => (
                                        <Reorder.Item
                                            key={value}
                                            value={value}
                                            data-testid={value}
                                        >
                                            {value}
                                        </Reorder.Item>
                                    ))}
                                </Reorder.Group>
                            </div>
                        ))}
                    </div>
                </Reorder.Board>
            )
        }

        const { getByTestId } = render(<ScrollingBoard />)

        /**
         * A 400px wide board that scrolls across to its last group, around
         * columns that scroll down. A browser computes a column's
         * overflow-x as auto too, and an item dragged out of it widens its
         * scrollable overflow, so it can scroll across a little as well.
         */
        const scrollLeft = (element: HTMLElement) => {
            let value = 0
            Object.defineProperty(element, "scrollLeft", {
                get: () => value,
                set: (latest) => (value = latest),
            })
            return () => value
        }
        const metrics = (
            element: HTMLElement,
            getRect: () => DOMRect,
            scrollWidth: number
        ) => {
            element.style.overflowX = "auto"
            element.style.overflowY = "auto"
            element.getBoundingClientRect = getRect
            const { width, height } = getRect()
            Object.defineProperties(element, {
                clientWidth: { value: width },
                clientHeight: { value: height },
                scrollWidth: { value: scrollWidth },
                scrollHeight: { value: height },
            })
            return scrollLeft(element)
        }

        const board = metrics(
            getByTestId("board"),
            () => box(0, 0, 400, 300),
            600
        )
        const columns = ["A", "B", "C"].map((id) => {
            const group = getByTestId(id)
            return metrics(
                getByTestId(`${id}-column`),
                () => group.getBoundingClientRect(),
                250
            )
        })

        // Into B, then on towards the board's right edge, short of C
        const gesture = await drag(getByTestId("a")).to(200, 0)
        expect(getByTestId("a").closest("ul")).toBe(getByTestId("B"))
        await gesture.to(320, 0)
        await gesture.to(340, 0)

        expect(board()).toBeGreaterThan(0)
        expect(columns.map((column) => column())).toEqual([0, 0, 0])

        await gesture.end()
    })

    it("drops into a virtualized group by the items it shows", async () => {
        let latest: Lists = {}
        function Virtualized({ shown }: { shown: number }) {
            const [lists, setLists] = useState<Lists>({
                A: ["a"],
                B: ["c", "d", "e"],
            })
            latest = lists
            return (
                <Reorder.Board>
                    {Object.keys(lists).map((id) => (
                        <Reorder.Group
                            key={id}
                            axis="y"
                            data-testid={id}
                            values={lists[id]}
                            onReorder={(order: string[]) =>
                                setLists((l) => ({ ...l, [id]: order }))
                            }
                        >
                            {lists[id]
                                .slice(0, id === "B" ? shown : undefined)
                                .map((value) => (
                                    <Reorder.Item
                                        key={value}
                                        value={value}
                                        data-testid={value}
                                    />
                                ))}
                        </Reorder.Group>
                    ))}
                </Reorder.Board>
            )
        }
        const { getByTestId, rerender } = render(<Virtualized shown={3} />)
        await act(nextFrame)

        // Scrolled: only "c" is still rendered, "d" and "e" stay in values
        rerender(<Virtualized shown={1} />)
        await act(nextFrame)

        // Its centre just below "c"
        const gesture = await drag(getByTestId("a")).to(200, 35)
        expect(latest).toEqual({ A: [], B: ["c", "a", "d", "e"] })
        await gesture.end()
    })

    it("doesn't move items between a group and a group inside its items", async () => {
        // A list of columns, each holding a list of cards
        function Columns() {
            const [columns, setColumns] = useState(["x", "y"])
            const [cards, setCards] = useState<Lists>({ x: ["a"], y: ["b"] })
            return (
                <Reorder.Board>
                    <Reorder.Group
                        axis="y"
                        data-testid="columns"
                        values={columns}
                        onReorder={setColumns}
                    >
                        {columns.map((id) => (
                            <Reorder.Item key={id} value={id} data-testid={id}>
                                <Reorder.Group
                                    axis="y"
                                    data-testid={`${id}-cards`}
                                    values={cards[id]}
                                    onReorder={(order) =>
                                        setCards((latest) => ({
                                            ...latest,
                                            [id]: order,
                                        }))
                                    }
                                >
                                    {cards[id].map((card) => (
                                        <Reorder.Item
                                            key={card}
                                            value={card}
                                            data-testid={card}
                                        />
                                    ))}
                                </Reorder.Group>
                            </Reorder.Item>
                        ))}
                    </Reorder.Group>
                </Reorder.Board>
            )
        }
        const { container, getByTestId } = render(<Columns />)
        // Which column holds which cards. Columns may reorder among themselves.
        const state = () => {
            const { columns, ...cards } = lists(container)
            return { columns: [...columns].sort(), ...cards }
        }
        const initial = state()

        // A card over the list of columns, outside any list of cards
        let gesture = await drag(getByTestId("a")).to(-170, 0)
        expect(state()).toEqual(initial)
        await gesture.end()

        // A column over another column's cards
        gesture = await drag(getByTestId("y")).to(200, -50)
        expect(state()).toEqual(initial)
        await gesture.end()
    })

    it("carries on after the dragged item unmounts mid-drag", async () => {
        const { container, getByTestId } = render(
            <Board initial={{ A: ["a", "b"], B: ["c"] }} />
        )

        const gesture = await drag(getByTestId("a")).to(10, 10)
        // The app removes it
        act(() => setBoardLists((latest) => ({ ...latest, A: ["b"] })))
        await gesture.to(20, 20)
        await gesture.end()

        // Items still move between groups
        const next = await drag(getByTestId("b")).to(200, 40)
        await next.to(200, 41)
        expect(lists(container)).toEqual({ A: [], B: ["c", "b"] })
        await next.end()
    })
})

describe("Reorder.Board keyboard", () => {
    const press = (element: Element, key: string) => {
        let result = true
        act(() => {
            result = fireEvent.keyDown(element, { key })
        })
        return result
    }

    function setup(initial: Lists = { A: ["a", "b"], B: ["c", "d"] }) {
        const onReorder = vi.fn()
        const result = render(
            <Board
                initial={initial}
                onReorder={onReorder}
                whileDrag={{ opacity: 0.5 }}
                /**
                 * Without layout animations: a keyboard move lands by where
                 * the items are drawn, so an item still animating into its
                 * slot would make the slot depend on timing.
                 */
                transition={{ type: false }}
            />
        )
        return { onReorder, ...result }
    }

    it("leaves arrows to the browser where there's no group", () => {
        const { getByTestId, onReorder } = setup()

        const a = getByTestId("a")
        press(a, " ")
        expect(press(a, "ArrowLeft")).toBe(true)
        expect(onReorder).not.toBeCalled()
    })

    it("doesn't move a grabbed item into a hidden group", () => {
        const { container, getByTestId } = render(
            <Board
                initial={{ H: ["h"], A: ["a"], B: ["b"] }}
                hidden="H"
                whileDrag={{ opacity: 0.5 }}
            />
        )

        const a = getByTestId("a")
        act(() => a.focus())
        press(a, " ")
        expect(press(a, "ArrowLeft")).toBe(true)
        expect(lists(container)).toEqual({ H: ["h"], A: ["a"], B: ["b"] })
        expect(document.activeElement).toBe(a)
    })

    it("skips a group that canMove refuses for the next one that way", async () => {
        const { container, getByTestId } = render(
            <Board
                initial={{ A: ["a"], B: ["b", "c"], C: [], D: ["d", "e"] }}
                // Up to two items in a group
                canMove={(_, __, to) => to.length < 2}
                whileDrag={{ opacity: 0.5 }}
            />
        )

        const a = getByTestId("a")
        act(() => a.focus())
        press(a, " ")
        expect(press(a, "ArrowRight")).toBe(false)
        await nextFrame()
        const moved = { A: [], B: ["b", "c"], C: ["a"], D: ["d", "e"] }
        expect(lists(container)).toEqual(moved)
        expect(document.activeElement).toBe(getByTestId("a"))

        // No group takes it further that way
        expect(press(getByTestId("a"), "ArrowRight")).toBe(true)
        expect(lists(container)).toEqual(moved)
    })

    it("returns the item on Escape whatever canMove says", async () => {
        const { container, getByTestId } = render(
            <Board
                initial={{ A: ["a", "b"], B: ["c"] }}
                // Nothing moves into A
                canMove={(_, __, to) => !to.includes("a")}
                whileDrag={{ opacity: 0.5 }}
            />
        )

        const b = getByTestId("b")
        act(() => b.focus())
        press(b, " ")
        press(b, "ArrowRight")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["a"], B: ["c", "b"] })

        press(getByTestId("b"), "Escape")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["a", "b"], B: ["c"] })
    })

    it("only moves past either end into a group that way, not one beside it", async () => {
        const { container, getByTestId } = setup({ A: ["a"], B: ["b"] })

        // A and B are side by side: neither's last item has anywhere to go
        // down, to the right or the left
        for (const id of ["a", "b"]) {
            const item = getByTestId(id)
            act(() => item.focus())
            press(item, " ")
            press(item, "ArrowDown")
            await nextFrame()
            expect(lists(container)).toEqual({ A: ["a"], B: ["b"] })
            expect(document.activeElement).toBe(getByTestId(id))
            press(getByTestId(id), " ")
        }
    })

    it("moves past either end into the group that way", async () => {
        const { container, getByTestId } = render(
            <Board
                initial={{ A: ["a", "b"], B: ["c"] }}
                stacked
                whileDrag={{ opacity: 0.5 }}
            />
        )

        const b = getByTestId("b")
        act(() => b.focus())
        press(b, " ")
        expect(press(b, "ArrowDown")).toBe(false)
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["a"], B: ["b", "c"] })

        press(getByTestId("b"), "ArrowUp")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["a", "b"], B: ["c"] })
    })

    it("keeps Home and End within the item's group", async () => {
        const { container, getByTestId } = render(
            <Board
                initial={{ A: ["a", "b"], B: ["c", "d"] }}
                stacked
                whileDrag={{ opacity: 0.5 }}
            />
        )

        const b = getByTestId("b")
        act(() => b.focus())
        press(b, " ")
        expect(press(b, "End")).toBe(false)
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["a", "b"], B: ["c", "d"] })

        press(getByTestId("b"), "Home")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["b", "a"], B: ["c", "d"] })

        press(getByTestId("b"), "Home")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["b", "a"], B: ["c", "d"] })
        expect(document.activeElement).toBe(getByTestId("b"))
    })

    it("waits for a move to another group to render before moving the item again", async () => {
        const { container, getByTestId } = setup()

        const a = getByTestId("a")
        act(() => a.focus())
        // As a test runner can send them, or as a user can type while a
        // transition renders the move: all before React renders it
        act(() => {
            fireEvent.keyDown(a, { key: " " })
            fireEvent.keyDown(a, { key: "ArrowRight" })
            fireEvent.keyDown(a, { key: "ArrowDown" })
        })
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["b"], B: ["a", "c", "d"] })

        // Once it has, arrows move it again
        press(getByTestId("a"), "ArrowDown")
        expect(lists(container)).toEqual({ A: ["b"], B: ["c", "a", "d"] })
    })

    it("waits for a move to another group to render before returning the item on Escape", async () => {
        const { container, getByTestId } = setup()

        const a = getByTestId("a")
        act(() => a.focus())
        press(a, " ")
        press(a, "ArrowDown")
        expect(lists(container)).toEqual({ A: ["b", "a"], B: ["c", "d"] })

        // Escape before React renders the move
        act(() => {
            fireEvent.keyDown(getByTestId("a"), { key: "ArrowRight" })
            fireEvent.keyDown(getByTestId("a"), { key: "Escape" })
        })
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["b"], B: ["c", "a", "d"] })
        expect(document.activeElement).toBe(getByTestId("a"))

        // Once it has, Escape returns it
        press(getByTestId("a"), "Escape")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["a", "b"], B: ["c", "d"] })
    })

    it("moves an item again after a keyboard move that never landed", async () => {
        const { container, getByTestId } = render(
            <Board
                initial={{ A: ["a", "b"], B: ["c"] }}
                // Only the group it joins ignores the move: the item disappears
                reject={(id) => id === "B"}
                whileDrag={{ opacity: 0.5 }}
            />
        )

        const a = getByTestId("a")
        act(() => a.focus())
        press(a, " ")
        press(a, "ArrowRight")
        await nextFrame()
        expect(lists(container)).toEqual({ A: ["b"], B: ["c"] })

        // The app puts it back (e.g. an undo), and it's grabbed again
        act(() => setBoardLists((latest) => ({ ...latest, A: ["a", "b"] })))
        await act(nextFrame)
        const restored = getByTestId("a")
        act(() => restored.focus())
        press(restored, " ")
        expect(press(restored, "ArrowDown")).toBe(false)
        expect(lists(container)).toEqual({ A: ["b", "a"], B: ["c"] })
    })
})
