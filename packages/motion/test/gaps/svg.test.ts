import { animate } from "motion"

describe("SVG values, as in Motion 15", () => {
    test("a unitless CSS property read in px animates without a unit", async () => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        const circle = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )
        circle.style.strokeWidth = "1px"
        svg.appendChild(circle)
        document.body.appendChild(svg)
        await animate(circle, { strokeWidth: 4 }, { duration: 0.05 })
        expect(circle.style.strokeWidth).toBe("4")
        svg.remove()
    })
})
