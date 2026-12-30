import { mix } from "../"
import { mixComplex } from "../complex"

describe("mix", () => {
    test("Supports legacy immediate call syntax", () => {
        const output = mix(0, 2, 0.25)
        expect(output).toBe(0.5)
    })

    test("mixes numbers", () => {
        const mixer = mix(0, 2)
        expect(mixer(0.25)).toBe(0.5)
    })

    test("mixes deep array", () => {
        const mixer = mix(
            { a: [0, 1], b: { c: 0, d: "1px" } },
            { a: [2, 3], b: { c: 1, d: "2px" } }
        )

        expect(mixer(0.5)).toEqual({ a: [1, 2], b: { c: 0.5, d: "1.5px" } })
    })

    test("mixes deep array", () => {
        const mixer = mix(
            [[0, 1], { c: 0, d: "1px" }],
            [[2, 3], { c: 1, d: "2px" }]
        )

        expect(mixer(0.5)).toEqual([[1, 2], { c: 0.5, d: "1.5px" }])
    })

    test("mixes complex values", () => {
        expect(mix("var(--test) 0px", "var(--test) 20px")(0.5)).toBe(
            "var(--test) 10px"
        )
        expect(mix("var(--test-1) 10px", "var(--test-9) 60px")(0.5)).toBe(
            "var(--test-9) 35px"
        )
    })

    test("mixes single unit values like complex values", () => {
        expect(mix("0%", "50%")(0.5)).toBe("25%")
        expect(mix("0px", "1px")(1 / 3)).toBe("0.33333px")
        expect(mix("-10px", "10px")(0.25)).toBe("-5px")
        expect(mix(".5em", "1.5em")(0.5)).toBe("1em")
        expect(mix("10deg", "20deg")(0)).toBe("10deg")
        expect(mix("10deg", "20deg")(1)).toBe("20deg")
        expect(mix("10", "20")(0.5)).toBe("15")
    })

    test("mixes mismatched or exotic units via the complex mixer", () => {
        expect(mix("0px", "50%")(0.5)).toBe("25%")
        // Exponents fall through to the complex mixer, which reads 1e2 as 100
        expect(mix("1e2px", "3e2px")(0.5)).toBe("200px")
        expect(mix("10px 0px", "20px 10px")(0.5)).toBe("15px 5px")
    })

    test("mixes single values with different units in the target's unit", () => {
        const pairs = [
            ["0", "100px"],
            ["10px", "20PX"],
            ["-5%", "1.5em"],
            ["10px", "0"],
        ]
        for (const [from, to] of pairs) {
            for (const p of [-0.2, 0, 0.3, 1, 1.2]) {
                expect(mix(from, to)(p)).toBe(mixComplex(from, to)(p))
            }
        }
        expect(mix("10px", "20PX")(0.5)).toBe("15PX")
    })

    test("shares a mixer between the same strings", () => {
        expect(mix("0px #000", "2px #fff")).toBe(mix("0px #000", "2px #fff"))
        expect(mix("#000", "#fff")).toBe(mix("#000", "#fff"))
    })

    test("shares mixers between elements that animate several values", () => {
        const mixAll = () => [
            mix("0px 0px", "10px 10px"),
            mix("#000", "#fff"),
            mix("#000", "#f00"),
            mix("blur(0px)", "blur(10px)"),
        ]
        const first = mixAll()
        mixAll().forEach((mixer, i) => expect(mixer).toBe(first[i]))
    })

    test("doesn't confuse or keep mixers of different strings", () => {
        const first = mix("0px 0px", "10px 10px")
        const others = Array.from({ length: 50 }, (_, i) =>
            mix(`0px ${i}px`, `10px ${i}px`)
        )

        others.forEach((mixer, i) => expect(mixer(0.5)).toBe(`5px ${i}px`))
        expect(first(0.5)).toBe("5px 5px")
        expect(mix("0px 0px", "10px 10px")).not.toBe(first)
        expect(mix("0px 0px", "10px 10px")(0.5)).toBe("5px 5px")
        expect(mix("10px 10px", "0px 0px")(0.1)).toBe("9px 9px")
        expect(mix("4px 4px", "0px 0px")(0.5)).toBe("2px 2px")
    })

    test("mixes binary visibility", () => {
        expect(mix("visible", "hidden")(0)).toBe("visible")
        expect(mix("visible", "hidden")(0.5)).toBe("visible")
        expect(mix("visible", "hidden")(1)).toBe("hidden")
        expect(mix("hidden", "visible")(0)).toBe("hidden")
        expect(mix("hidden", "visible")(0.5)).toBe("visible")
        expect(mix("hidden", "visible")(1)).toBe("visible")
        expect(mix("block", "none")(0)).toBe("block")
        expect(mix("block", "none")(0.5)).toBe("block")
        expect(mix("block", "none")(1)).toBe("none")
        expect(mix("none", "block")(0)).toBe("none")
        expect(mix("none", "block")(0.5)).toBe("block")
        expect(mix("none", "block")(1)).toBe("block")
    })
})
