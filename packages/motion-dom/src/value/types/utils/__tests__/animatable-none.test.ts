import { getAnimatableNone } from "../animatable-none"

describe("getAnimatableNone", () => {
    test("returns the none for each key and value, in any order", () => {
        expect(getAnimatableNone("borderRadius", "50%")).toBe("0%")
        expect(getAnimatableNone("borderRadius", "50%")).toBe("0%")
        expect(getAnimatableNone("borderRadius", "10px")).toBe("0px")
        expect(getAnimatableNone("backgroundColor", "#ff0088")).toBe(
            "rgba(255, 0, 136, 0)"
        )
        expect(getAnimatableNone("borderRadius", "10px")).toBe("0px")
        /**
         * The same value has a different none for a different key.
         */
        expect(getAnimatableNone("filter", "brightness(0.5)")).toBe(
            "brightness(1)"
        )
        expect(getAnimatableNone("boxShadow", "brightness(0.5)")).toBe(
            "brightness(0)"
        )
        expect(getAnimatableNone("filter", "brightness(0.5)")).toBe(
            "brightness(1)"
        )
    })
})

test("preserves nested shadow colors and subsequent filters", () => {
    const shadow = "drop-shadow(0 4px 12px rgba(0,0,0,0.5))"
    expect(getAnimatableNone("filter", shadow + " blur(5px)")).toBe(
        shadow + " blur(0px)"
    )
})

test("doesn't rewrite numbers in filter references", () => {
    expect(getAnimatableNone("filter", "url(#blur2) contrast(50%)")).toBe(
        "url(#blur2) contrast(100%)"
    )
})

test("keeps nested filter expressions intact", () => {
    const filter = "blur(calc(var(--blur) / 2)) brightness(var(--level, 1))"
    expect(getAnimatableNone("filter", filter)).toBe(filter)
})

test("distinguishes unitless filter arguments from percentages despite whitespace", () => {
    expect(getAnimatableNone("filter", "brightness( 0.4 )")).toBe(
        "brightness(1)"
    )
})

test("filter defaults are case insensitive", () => {
    expect(getAnimatableNone("filter", "CONTRAST(30%)")).toBe("CONTRAST(100%)")
})

test.each(["backdropFilter", "WebkitBackdropFilter"])(
    "uses neutral filter functions for %s",
    (key) => {
        expect(getAnimatableNone(key, "brightness(2) saturate(50%)")).toBe(
            "brightness(1) saturate(100%)"
        )
    }
)

test("preserves calc divisors when zeroing mask gradients", () => {
    expect(
        getAnimatableNone("mask", "linear-gradient(#fff calc(50% / 2), #0000)")
    ).toBe(
        "linear-gradient(rgba(255, 255, 255, 1) calc(0% / 2), rgba(0, 0, 0, 1))"
    )
})

test.each([
    ["calc(50% / (2))", "calc(0% / (2))"],
    ["calc(50% / (3 * 2))", "calc(0% / (3 * 2))"],
    ["calc((10% + 50%) / 2)", "calc((0% + 0%) / 2)"],
])("preserves the whole divisor of %s", (stop, none) => {
    expect(
        getAnimatableNone("mask", `linear-gradient(#fff ${stop}, #0000)`)
    ).toBe(`linear-gradient(rgba(255, 255, 255, 1) ${none}, rgba(0, 0, 0, 1))`)
})

test("zeroes the size after the slash of a mask shorthand", () => {
    expect(
        getAnimatableNone(
            "mask",
            "linear-gradient(#fff, #0000) 50% 50% / 200% calc(100% / 2)"
        )
    ).toBe(
        "linear-gradient(rgba(255, 255, 255, 1), rgba(0, 0, 0, 1)) 0% 0% / 0% calc(0% / 2)"
    )
})
