import { mixComplex } from "../complex"

test("mixComplex", () => {
    expect(mixComplex("20px", "10px")(0.5)).toBe("15px")
    expect(
        mixComplex(
            "20px, rgba(0, 0, 0, 0)",
            "10px, rgba(255, 255, 255, 1)"
        )(0.5)
    ).toBe("15px, rgba(180, 180, 180, 0.5)")
    expect(mixComplex("20px, #0000", "10px, #ffff")(0.5)).toBe(
        "15px, rgba(180, 180, 180, 0.5)"
    )
})

test("mixComplex gracefully handles numbers", () => {
    expect(mixComplex(20, "10")(0.5)).toBe("15")
})

test("mixComplex errors", () => {
    expect(mixComplex("hsla(100%, 100, 100, 1)", "#fff")(0)).toBe(
        "rgba(255, 255, 255, 1)"
    )
    expect(mixComplex("hsla(100%, 100, 100, 1)", "#fff")(0.1)).toBe(
        "rgba(255, 255, 255, 1)"
    )
})

test("mixComplex mixes var() and unit types", () => {
    expect(mixComplex("var(--test) 0px", "var(--test) 20px")(0.5)).toBe(
        "var(--test) 10px"
    )
    expect(mixComplex("var(--test-1) 10px", "var(--test-9) 60px")(0.5)).toBe(
        "var(--test-9) 35px"
    )
})

test("mixComplex can interpolate out-of-order values", () => {
    expect(mixComplex("#fff 0px 0px", "20px 0px #000")(0.5)).toBe(
        "10px 0px rgba(180, 180, 180, 1)"
    )
})

test("mixComplex can animate from a value-less prop", () => {
    expect(mixComplex("#fff 0 0px", "#000 20px 0px")(0.5)).toBe(
        "rgba(180, 180, 180, 1) 10px 0px"
    )
})

test("mixComplex can animate from a value with extra zeros", () => {
    expect(mixComplex("#fff 0 0px 0px", "20px 0px #000")(0.5)).toBe(
        "10px 0px rgba(180, 180, 180, 1)"
    )
})

test("mixComplex will only interpolate values outside of CSS variables", () => {
    const mixer = mixComplex(
        "#fff 0 var(--grey, 0px) 10px",
        "#000 0 var(--grey, 10px) 0px"
    )
    expect(mixer(0)).toBe("rgba(255, 255, 255, 1) 0 var(--grey, 0px) 10px")
    expect(mixer(0.5)).toBe("rgba(180, 180, 180, 1) 0 var(--grey, 10px) 5px")
    expect(mixer(1)).toBe("rgba(0, 0, 0, 1) 0 var(--grey, 10px) 0px")
})

test("mixComplex pairs values of the same type in order", () => {
    expect(
        mixComplex(
            "#fff var(--a) 1px 2px #000",
            "10px var(--b) #000 20px rgb(255, 255, 255)"
        )(0.5)
    ).toBe("5.5px var(--b) rgba(180, 180, 180, 1) 11px rgba(180, 180, 180, 1)")
})

test("mixComplex doesn't mix when a value has no pair", () => {
    const expectImmediate = (from: string, to: string) => {
        const mixer = mixComplex(from, to)
        expect(mixer(0)).toBe(from)
        expect(mixer(0.5)).toBe(to)
    }

    expectImmediate("1px #000", "1px #000 #fff")
    expectImmediate("1px #000 #fff", "1px #000")
    expectImmediate("1px var(--a)", "1px 2px")
    expectImmediate("1px var(--a)", "1px")
    expectImmediate("1px", "1px 2px")
})

test("mixComplex mixes upper case colors and variables", () => {
    expect(mixComplex("0px RGB(0, 0, 0)", "10px RGBA(255 0 0 / 0)")(0.5)).toBe(
        "5px rgba(180, 0, 0, 0.5)"
    )
    expect(mixComplex("0px HSL(0, 0%, 0%)", "10px #FFF")(0.5)).toBe(
        "5px rgba(180, 180, 180, 1)"
    )
    expect(mixComplex("0px VAR(--a)", "10px VAR(--b)")(0.5)).toBe(
        "5px VAR(--b)"
    )
})

test("mixComplex reads percentage alpha in a shadow", () => {
    expect(
        mixComplex(
            "0px 0px 0px rgb(0 0 0 / 0%)",
            "0px 10px 20px rgb(0 0 0 / 50%)"
        )(0.5)
    ).toBe("0px 5px 10px rgba(0, 0, 0, 0.25)")
})
