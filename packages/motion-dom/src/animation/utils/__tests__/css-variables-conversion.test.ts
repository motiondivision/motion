import { parseCSSVariable } from "../css-variables-conversion"

describe("parseCSSVariable", () => {
    test("retains the case of names and trims token whitespace", () => {
        expect(
            parseCSSVariable("VAR( --myColor  ,  var(--b, blue)  )")
        ).toEqual(["--myColor", "var(--b, blue)"])
    })

    test.each(["rgb(10 20 30 / 50%)", "calc(2px + var(--gap) * 3)"])(
        "preserves a functional fallback %s",
        (fallback) => {
            expect(parseCSSVariable(`var(--a, ${fallback})`)).toEqual([
                "--a",
                fallback,
            ])
        }
    )

    test("ignores closing parentheses in trailing metadata", () => {
        expect(parseCSSVariable("var(--a, red) /* color (warm) */")).toEqual([
            "--a",
            "red",
        ])
    })
})
