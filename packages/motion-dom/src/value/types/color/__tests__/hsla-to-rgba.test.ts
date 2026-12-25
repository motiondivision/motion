import { hslaToRgba } from "../hsla-to-rgba"

describe("hslaToRgba", () => {
    test("Correctly converts hsla to rgba", () => {
        expect(
            hslaToRgba({
                hue: 190,
                saturation: 100,
                lightness: 80,
                alpha: 1,
            })
        ).toEqual({ red: 153, green: 238, blue: 255, alpha: 1 })
    })

    test.each([-600, -300, -240, 60, 420, 780])(
        "Hue wraps, so %d is the same colour as its equivalent",
        (hue) => {
            const convert = (hue: number) =>
                hslaToRgba({ hue, saturation: 100, lightness: 50, alpha: 1 })

            expect(convert(hue)).toEqual(convert(((hue % 360) + 360) % 360))
        }
    )
})
