import { frame } from "../../frameloop"
import { motionValue } from "../../value"
import { styleEffect } from "../style"
import { readSVGValue, svgEffect } from "../svg"

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.postRender(() => resolve())
    })
}

describe("svgEffect", () => {
    it("renders SVG CSS properties as styles", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )
        const values = {
            transform: motionValue("translateX(10px)"),
            opacity: motionValue(0.5),
            offsetDistance: motionValue("25%"),
            offsetPath: motionValue('path("M 0 0 L 1 1")'),
            offsetRotate: motionValue("auto"),
            offsetAnchor: motionValue("center"),
        }

        svgEffect(element, values)
        await nextFrame()

        expect(element.style.transform).toBe("translateX(10px)")
        expect(element.style.opacity).toBe("0.5")
        expect(element.style.offsetDistance).toBe("25%")
        expect(element.style.offsetPath).toBe('path("M 0 0 L 1 1")')
        expect(element.style.offsetRotate).toBe("auto")
        expect(element.style.offsetAnchor).toBe("center")

        for (const key in values) {
            expect(element.getAttribute(key)).toBeNull()
        }
    })

    it("renders CSS variables as styles, not attributes (issue #3825)", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        )
        const x = motionValue(0.5)

        svgEffect(element, { "--x": x })
        await nextFrame()

        expect(element.style.getPropertyValue("--x")).toBe("0.5")
        expect(element.hasAttribute("--x")).toBe(false)

        x.set(1)
        await nextFrame()

        expect(element.style.getPropertyValue("--x")).toBe("1")
    })

    it("sets feMorphology radius as unitless number (issue #2779)", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "feMorphology"
        )

        // Create motion value for radius
        const radius = motionValue(4)

        // Apply svg effect
        svgEffect(element, {
            radius,
        })

        await nextFrame()

        // Verify radius is set as unitless number, not with "px" suffix
        // This was the bug - radius was being set as "4px" instead of "4"
        expect(element.getAttribute("radius")).toBe("4")
    })

    it("sets SVG attributes and styles after svgEffect is applied", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )

        // Create motion values
        const cx = motionValue("100")
        const cy = motionValue("200")
        const fill = motionValue("red")
        const stroke = motionValue("blue")

        // Apply svg effect
        svgEffect(element, {
            cx,
            cy,
            fill,
            stroke,
        })

        await nextFrame()

        // Verify attributes and styles are set
        expect(element.getAttribute("cx")).toBe("100")
        expect(element.getAttribute("cy")).toBe("200")
        expect(element.style.fill).toBe("red")
        expect(element.style.stroke).toBe("blue")
    })

    it("updates SVG attributes and styles when motion values change", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )

        // Create motion values
        const cx = motionValue("100")
        const fill = motionValue("red")

        // Apply svg effect
        svgEffect(element, {
            cx,
            fill,
        })

        await nextFrame()

        // Verify initial attributes and styles
        expect(element.getAttribute("cx")).toBe("100")
        expect(element.style.fill).toBe("red")

        // Change motion values
        cx.set("200")
        fill.set("blue")

        // Updates should be scheduled for the next frame render
        // Attributes and styles should not have changed yet
        expect(element.getAttribute("cx")).toBe("100")
        expect(element.style.fill).toBe("red")

        await nextFrame()

        // Verify attributes and styles are updated
        expect(element.getAttribute("cx")).toBe("200")
        expect(element.style.fill).toBe("blue")
    })

    it("handles multiple SVG elements", async () => {
        // Create additional elements
        const element1 = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )
        const element2 = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )

        const cx = motionValue("100")
        const fill = motionValue("red")

        svgEffect([element1, element2], {
            cx,
            fill,
        })

        await nextFrame()

        expect(element1.getAttribute("cx")).toBe("100")
        expect(element1.style.fill).toBe("red")
        expect(element2.getAttribute("cx")).toBe("100")
        expect(element2.style.fill).toBe("red")

        cx.set("200")
        fill.set("blue")

        await nextFrame()

        expect(element1.getAttribute("cx")).toBe("200")
        expect(element1.style.fill).toBe("blue")
        expect(element2.getAttribute("cx")).toBe("200")
        expect(element2.style.fill).toBe("blue")
    })

    it("returns cleanup function that stops updating SVG attributes and styles", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )
        // Create motion values
        const cx = motionValue("100")
        const fill = motionValue("red")

        // Apply svg effect and get cleanup function
        const cleanup = svgEffect(element, {
            cx,
            fill,
        })

        await nextFrame()

        // Verify initial attributes and styles
        expect(element.getAttribute("cx")).toBe("100")
        expect(element.style.fill).toBe("red")

        // Change values and verify update on next frame
        cx.set("200")
        fill.set("blue")

        await nextFrame()

        // Verify update happened
        expect(element.getAttribute("cx")).toBe("200")
        expect(element.style.fill).toBe("blue")

        // Call cleanup function
        cleanup()

        // Change values again
        cx.set("300")
        fill.set("green")

        await nextFrame()

        // Verify attributes and styles didn't change after cleanup
        expect(element.getAttribute("cx")).toBe("200")
        expect(element.style.fill).toBe("blue")
    })

    it("handles both camelCase and kebab-case style properties", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )

        // Create motion values for both camelCase and kebab-case
        const transformBox = motionValue("fill-box")
        const transformOrigin = motionValue("center")

        // Apply svg effect
        svgEffect(element, {
            transformBox,
            "transform-origin": transformOrigin,
        })

        await nextFrame()

        // Verify both properties are set via style
        expect(element.style.transformBox).toBe("fill-box")
        expect(element.style.transformOrigin).toBe("center")

        // Update values
        transformBox.set("view-box")
        transformOrigin.set("top left")

        await nextFrame()

        // Verify updates are applied via style
        expect(element.style.transformBox).toBe("view-box")
        expect(element.style.transformOrigin).toBe("top left")
    })

    it("handles path-related properties correctly", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        )

        // Create motion values for path properties
        const pathOffset = motionValue("0.5")
        const pathLength = motionValue("2")
        const pathSpacing = motionValue("1")

        // Apply svg effect
        svgEffect(element, {
            pathLength,
            pathOffset,
            pathSpacing,
        })

        await nextFrame()

        // Verify initial path properties (uses unitless values to avoid Safari zoom bug)
        expect(element.getAttribute("pathLength")).toBe("1")
        expect(element.getAttribute("stroke-dashoffset")).toBe("-0.5")
        expect(element.getAttribute("stroke-dasharray")).toBe("2 1")

        // Update values
        pathOffset.set("0.25")
        pathLength.set("3")
        pathSpacing.set("2")

        await nextFrame()

        // Verify updated path properties
        expect(element.getAttribute("pathLength")).toBe("1")
        expect(element.getAttribute("stroke-dashoffset")).toBe("-0.25")
        expect(element.getAttribute("stroke-dasharray")).toBe("3 2")
    })

    it("handles path properties with cleanup", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        )

        const pathOffset = motionValue("0.5")
        const pathLength = motionValue("2")
        const pathSpacing = motionValue("1")

        const cleanup = svgEffect(element, {
            pathOffset,
            pathLength,
            pathSpacing,
        })

        await nextFrame()

        // Verify initial values (uses unitless values to avoid Safari zoom bug)
        expect(element.getAttribute("stroke-dashoffset")).toBe("-0.5")
        expect(element.getAttribute("stroke-dasharray")).toBe("2 1")

        // Update values
        pathOffset.set("0.25")
        pathLength.set("3")
        pathSpacing.set("2")

        await nextFrame()

        // Verify updates
        expect(element.getAttribute("stroke-dashoffset")).toBe("-0.25")
        expect(element.getAttribute("stroke-dasharray")).toBe("3 2")

        // Cleanup
        cleanup()

        // Update values again
        pathOffset.set("0.75")
        pathLength.set("4")
        pathSpacing.set("3")

        await nextFrame()

        // Verify values didn't change after cleanup
        expect(element.getAttribute("stroke-dashoffset")).toBe("-0.25")
        expect(element.getAttribute("stroke-dasharray")).toBe("3 2")
    })

    test("adds to the transform of an element a style effect reached first", async () => {
        const element = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "circle"
        )
        const scale = motionValue(2)
        styleEffect(element, { scale })
        await nextFrame()

        svgEffect(element, { rotate: motionValue(20) })
        await nextFrame()
        expect(element.style.transform).toBe("scale(2) rotate(20deg)")
        expect(svgEffect.get(element, "scale")).toBe(scale)

        scale.set(3)
        await nextFrame()
        expect(element.style.transform).toBe("scale(3) rotate(20deg)")
    })
})

describe("readSVGValue", () => {
    const circle = () =>
        document.createElementNS("http://www.w3.org/2000/svg", "circle")

    test.each([
        ["transform", "translateX(10px)"],
        ["opacity", "0.5"],
        ["offsetDistance", "25%"],
        ["offsetPath", 'path("M 0 0 L 1 1")'],
        ["offsetRotate", "auto"],
        ["offsetAnchor", "center"],
    ])("reads %s from CSS style", (key, value) => {
        const element = circle()
        element.style[key as any] = value

        expect(readSVGValue(element, key)).toBe(value)
    })

    test.each([
        ["transform", "translate(10 20)"],
        ["opacity", "0.25"],
        ["offsetDistance", "50%"],
        ["offsetPath", "none"],
        ["offsetRotate", "reverse"],
        ["offsetAnchor", "auto"],
    ])(
        "falls back to the %s attribute when the computed style is empty",
        (key, value) => {
            const element = circle()
            element.setAttribute(
                key.replace(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`),
                value
            )

            expect(readSVGValue(element, key)).toBe(value)
        }
    )

    test("prefers the computed style over the attribute", () => {
        const element = circle()
        element.setAttribute("opacity", "0.25")
        element.style.opacity = "0.5"

        expect(readSVGValue(element, "opacity")).toBe("0.5")
    })

    test("reads 0 when neither style nor attribute is set", () => {
        expect(readSVGValue(circle(), "opacity")).toBe(0)
    })
})
