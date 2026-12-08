import { easingDefinitionToFunction } from "motion-utils"
import { getOriginIndex, stagger } from "../stagger"

describe("stagger", () => {
    test("Creates a stagger function", () => {
        expect(stagger(0.1)(0, 10)).toEqual(0)
        expect(stagger(0.1)(2, 10)).toEqual(0.2)
    })

    test("Accepts startDelay", () => {
        expect(stagger(0.1, { startDelay: 0.2 })(0, 10)).toEqual(0.2)
        expect(stagger(0.1, { startDelay: 0.2 })(2, 10)).toEqual(0.4)
    })

    test("Accepts from", () => {
        expect(stagger(0.1, { from: 2 })(0, 10)).toEqual(0.2)
        expect(stagger(0.1, { from: "first" })(2, 10)).toEqual(0.2)
        expect(stagger(0.1, { from: "last" })(9, 10)).toEqual(0)
        expect(stagger(0.1, { from: "last" })(5, 10)).toEqual(0.4)
        expect(stagger(0.1, { from: "center" })(2, 10)).toEqual(0.25)
    })

    test("Accepts easing", () => {
        expect(stagger(0.1, { ease: "linear" })(5, 10)).toEqual(0.5)

        const expectedEaseIn = easingDefinitionToFunction("easeIn")(0.5)
        expect(stagger(0.1, { ease: "easeIn" })(5, 10)).toEqual(expectedEaseIn)

        const expectedEaseOut = easingDefinitionToFunction("easeOut")(0.5)
        expect(stagger(0.1, { ease: "easeOut" })(5, 10)).toEqual(
            expectedEaseOut
        )

        expect(stagger(0.1, { ease: (v: number) => v / 2 })(4, 10)).toEqual(0.2)
    })
})

describe("stagger with from outside the element range", () => {
    test("Keeps measuring along one line", () => {
        expect(stagger(0.1, { from: 15 })(0, 10)).toEqual(1.5)
        expect(stagger(0.1, { from: 2 })(0, 2)).toEqual(0.2)
        expect(stagger(0.1, { from: -2 })(0, 5)).toEqual(0.2)
    })
})

describe("stagger from edges", () => {
    test("Starts at both ends and works inward", () => {
        const delay = stagger(0.1, { from: "edges" })
        expect([0, 1, 2, 3, 4].map((i) => delay(i, 5))).toEqual([
            0, 0.1, 0.2, 0.1, 0,
        ])
        expect([0, 1, 2, 3].map((i) => delay(i, 4))).toEqual([0, 0.1, 0.1, 0])
    })

    test("Accepts startDelay", () => {
        expect(stagger(0.1, { from: "edges", startDelay: 1 })(4, 5)).toEqual(1)
    })
})

describe("stagger from random", () => {
    test("Gives each element a distinct step", () => {
        const delay = stagger(0.1, { from: "random" })
        const delays = Array.from({ length: 20 }, (_, i) =>
            Math.round(delay(i, 20) * 10)
        )
        expect([...delays].sort((a, b) => a - b)).toEqual(
            Array.from({ length: 20 }, (_, i) => i)
        )
    })

    test("Returns a stable delay for the same element", () => {
        const delay = stagger(0.1, { from: "random" })
        const first = Array.from({ length: 10 }, (_, i) => delay(i, 10))
        const second = Array.from({ length: 10 }, (_, i) => delay(i, 10))
        expect(second).toEqual(first)
    })

    test("Keeps each element count's order when counts interleave", () => {
        const delay = stagger(0.1, { from: "random" })
        const six: number[] = []
        for (let i = 0; i < 6; i++) {
            six.push(Math.round(delay(i, 6) * 10))
            delay(i % 4, 4)
        }
        expect(six.sort()).toEqual([0, 1, 2, 3, 4, 5])
        expect(delay(2, 6)).toEqual(delay(2, 6))
    })

    test("Uses a new order when the number of elements changes", () => {
        const delay = stagger(0.1, { from: "random" })
        delay(0, 10)
        const delays = Array.from({ length: 4 }, (_, i) =>
            Math.round(delay(i, 4) * 10)
        )
        expect(delays.sort()).toEqual([0, 1, 2, 3])
    })
})

describe("stagger grid", () => {
    const round = (v: number) => Math.round(v * 1000) / 1000

    test("Uses the 2D distance from the first cell by default", () => {
        const delay = stagger(0.1, { grid: [3, 2] })
        // Row 0: cells 0, 1, 2. Row 1: cells 3, 4, 5.
        expect([0, 1, 2, 3, 4, 5].map((i) => round(delay(i, 6)))).toEqual([
            0,
            0.1,
            0.2,
            0.1,
            round(0.1 * Math.SQRT2),
            round(0.1 * Math.sqrt(5)),
        ])
    })

    test("Accepts from: center", () => {
        const delay = stagger(0.1, { grid: [3, 3], from: "center" })
        expect(delay(4, 9)).toEqual(0)
        expect(round(delay(1, 9))).toEqual(0.1)
        expect(round(delay(0, 9))).toEqual(round(0.1 * Math.SQRT2))
    })

    test("Accepts from: last", () => {
        const delay = stagger(0.1, { grid: [3, 3], from: "last" })
        expect(delay(8, 9)).toEqual(0)
        expect(round(delay(0, 9))).toEqual(round(0.2 * Math.SQRT2))
    })

    test("Accepts an index as from", () => {
        const delay = stagger(0.1, { grid: [3, 3], from: 2 })
        expect(delay(2, 9)).toEqual(0)
        expect(round(delay(0, 9))).toEqual(0.2)
        expect(round(delay(8, 9))).toEqual(0.2)
    })

    test("Accepts from: edges", () => {
        const delay = stagger(0.1, { grid: [5, 5], from: "edges" })
        expect(delay(0, 25)).toEqual(0)
        expect(delay(2, 25)).toEqual(0)
        expect(round(delay(6, 25))).toEqual(0.1)
        expect(round(delay(12, 25))).toEqual(0.2)
    })

    test("Works inward along a single column with from: edges", () => {
        const delay = stagger(0.1, { grid: [1, 5], from: "edges" })
        expect([0, 1, 2, 3, 4].map((i) => round(delay(i, 5)))).toEqual([
            0, 0.1, 0.2, 0.1, 0,
        ])
    })

    test("Adds rows when there are more elements than cells", () => {
        const delay = stagger(0.1, { grid: [2, 2], from: "edges" })
        const delays = Array.from({ length: 6 }, (_, i) => delay(i, 6))
        expect(Math.min(...delays)).toEqual(0)
        expect(round(delay(2, 6))).toEqual(0)

        const fromLast = stagger(0.1, { grid: [3, 3], from: "last" })
        expect(fromLast(11, 12)).toEqual(0)
    })

    test("Accepts from: random", () => {
        const delay = stagger(0.1, { grid: [3, 3], from: "random" })
        const delays = Array.from({ length: 9 }, (_, i) =>
            Math.round(delay(i, 9) * 10)
        )
        expect(delays.sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    })

    test("Eases across the farthest cell", () => {
        const delay = stagger(0.1, {
            grid: [3, 3],
            from: "center",
            ease: (v: number) => v * v,
        })
        const max = 0.1 * Math.SQRT2
        expect(round(delay(0, 9))).toEqual(round(max))
        expect(round(delay(1, 9))).toEqual(round((0.1 / max) ** 2 * max))
    })
})

describe("stagger grid: auto", () => {
    const round = (v: number) => Math.round(v * 1000) / 1000

    /**
     * Elements whose boxes are given as [left, top, width, height].
     */
    const place = (boxes: number[][]) =>
        boxes.map(([left, top, width, height]) => {
            const element = document.createElement("div")
            element.getBoundingClientRect = jest.fn(
                () => ({ left, top, width, height } as DOMRect)
            )
            return element
        })

    /**
     * Square 100px cells with a 20px gap, laid out in rows of `columns`.
     */
    const layout = (total: number, columns: number) =>
        place(
            Array.from({ length: total }, (_, i) => [
                (i % columns) * 120,
                Math.floor(i / columns) * 120,
                100,
                100,
            ])
        )

    const delays = (delay: ReturnType<typeof stagger>, targets: Element[]) =>
        targets.map((_, i) => round(delay(i, targets.length, targets)))

    const explicit = (
        options: Parameters<typeof stagger>[1],
        total: number
    ) => {
        const delay = stagger(0.1, options)
        return Array.from({ length: total }, (_, i) => round(delay(i, total)))
    }

    test("Reads the columns from the layout", () => {
        const delay = stagger(0.1, { grid: "auto" })
        expect(delays(delay, layout(6, 3))).toEqual(
            explicit({ grid: [3, 2] }, 6)
        )
    })

    test("Follows the layout when the columns change", () => {
        expect(delays(stagger(0.1, { grid: "auto" }), layout(12, 4))).toEqual(
            explicit({ grid: [4, 3] }, 12)
        )
        expect(delays(stagger(0.1, { grid: "auto" }), layout(12, 3))).toEqual(
            explicit({ grid: [3, 4] }, 12)
        )
    })

    test("Matches an explicit grid for each from", () => {
        for (const from of ["first", "last", "center", "edges", 7] as const) {
            expect(
                delays(stagger(0.1, { grid: "auto", from }), layout(12, 4))
            ).toEqual(explicit({ grid: [4, 3], from }, 12))
        }
    })

    test("Eases across the farthest element", () => {
        const options = {
            from: "center" as const,
            ease: (v: number) => v * v,
        }
        expect(
            delays(stagger(0.1, { ...options, grid: "auto" }), layout(9, 3))
        ).toEqual(explicit({ ...options, grid: [3, 3] }, 9))
    })

    test("Gives each element a distinct step with from: random", () => {
        const targets = layout(9, 3)
        const result = delays(
            stagger(0.1, { grid: "auto", from: "random" }),
            targets
        ).map((v) => Math.round(v * 10))
        expect(result.sort((a, b) => a - b)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8,
        ])
    })

    test("Uses pixel distances in an irregular layout", () => {
        // A wrapping row: a wide element, then two narrow ones, then a
        // second line with one element under the gap between them.
        const targets = place([
            [0, 0, 200, 100],
            [220, 0, 100, 100],
            [340, 0, 100, 100],
            [270, 120, 100, 100],
        ])
        const result = delays(stagger(0.1, { grid: "auto" }), targets)

        // Centres: (100, 50), (270, 50), (390, 50), (320, 170)
        const centres = [
            [100, 50],
            [270, 50],
            [390, 50],
            [320, 170],
        ]
        const nearest = centres.map(([x, y]) =>
            Math.min(
                ...centres.map(([u, v]) => Math.hypot(u - x, v - y) || Infinity)
            )
        )
        const unit = nearest.reduce((a, b) => a + b) / nearest.length
        // from: "first" is the top left of the layout's bounds
        expect(result).toEqual(
            centres.map(([x, y]) =>
                round((0.1 * Math.hypot(x - 100, y - 50)) / unit)
            )
        )
        // The element under the gap starts after the wide one, but before
        // the far right one
        expect(result[3]).toBeGreaterThan(result[1])
        expect(result[3]).toBeLessThan(result[2])
    })

    test("Measures each element once for a set of targets", () => {
        const targets = layout(9, 3)
        const delay = stagger(0.1, { grid: "auto" })
        delays(delay, targets)
        delays(delay, targets)

        for (const target of targets) {
            expect(target.getBoundingClientRect).toHaveBeenCalledTimes(1)
        }
    })

    test("Measures again for a new set of targets", () => {
        const delay = stagger(0.1, { grid: "auto", from: "last" })
        expect(delays(delay, layout(6, 3))).toEqual(
            explicit({ grid: [3, 2], from: "last" }, 6)
        )
        expect(delays(delay, layout(6, 2))).toEqual(
            explicit({ grid: [2, 3], from: "last" }, 6)
        )
    })

    test("Falls back to a single row without measurable targets", () => {
        const delay = stagger(0.1, { grid: "auto", from: "center" })
        expect(Array.from({ length: 5 }, (_, i) => delay(i, 5))).toEqual(
            explicit({ from: "center" }, 5)
        )
        expect(
            [{}, {}, {}].map((_, i, all) => round(delay(i, 3, all)))
        ).toEqual(explicit({ from: "center" }, 3))
        expect(
            delays(
                delay,
                place([
                    [0, 0, 0, 0],
                    [0, 0, 0, 0],
                ])
            )
        ).toEqual(explicit({ from: "center" }, 2))
    })
})

describe("getOriginIndex", () => {
    test("Returns correct index", () => {
        expect(getOriginIndex("first", 9)).toEqual(0)
        expect(getOriginIndex("last", 9)).toEqual(8)
        expect(getOriginIndex("center", 9)).toEqual(4)
        expect(getOriginIndex("center", 10)).toEqual(4.5)
    })
})
