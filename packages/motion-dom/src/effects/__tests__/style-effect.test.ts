import "../../animation/animate/element"
import { frame } from "../../frameloop"
import { motionValue } from "../../value"
import { styleEffect } from "../style"

async function nextFrame() {
    return new Promise<void>((resolve) => {
        frame.postRender(() => resolve())
    })
}

describe("styleEffect", () => {
    it("keeps transform order when bindings are added after rendering", async () => {
        const element = document.createElement("div")
        const rotate = motionValue(45)
        const x = motionValue(0)
        styleEffect(element, { rotate })
        await nextFrame()
        styleEffect(element, { x })
        x.set(20)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(20px) rotate(45deg)")
        x.set(0)
        rotate.set(0)
        await nextFrame()
        expect(element.style.transform).toBe("none")
    })

    it("writes the transforms it is bound to, in transform order", async () => {
        const element = document.createElement("div")
        const scale = motionValue(2)
        const rotate = motionValue(45)
        const y = motionValue(5)
        const x = motionValue(10)
        styleEffect(element, { scale })
        styleEffect(element, { rotate, y })
        const stopX = styleEffect(element, { x })
        await nextFrame()
        expect(element.style.transform).toBe(
            "translateX(10px) translateY(5px) scale(2) rotate(45deg)"
        )

        /**
         * A key that is no longer bound keeps its last value.
         */
        stopX()
        x.set(20)
        y.set(0)
        await nextFrame()
        expect(element.style.transform).toBe(
            "translateX(10px) scale(2) rotate(45deg)"
        )

        /**
         * A key that is bound again goes back to its own place.
         */
        styleEffect(element, { x: motionValue(1) })
        scale.set(1)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(1px) rotate(45deg)")
    })

    it("writes a path rotation after the other transforms", async () => {
        const element = document.createElement("div")
        const pathRotation = motionValue(90)
        const x = motionValue(0)
        styleEffect(element, { pathRotation, x } as any)
        await nextFrame()
        expect(element.style.transform).toBe("rotate(90deg)")

        x.set(10)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(10px) rotate(90deg)")
    })

    it("renders a transform key rebound to a new motion value", async () => {
        const element = document.createElement("div")
        const x = motionValue(10)
        const scale = motionValue(2)
        styleEffect(element, { x, scale })
        await nextFrame()
        expect(element.style.transform).toBe("translateX(10px) scale(2)")

        const replacement = motionValue(30)
        styleEffect(element, { x: replacement })
        await nextFrame()
        expect(element.style.transform).toBe("translateX(30px) scale(2)")

        // The old value no longer drives the element
        x.set(99)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(30px) scale(2)")

        replacement.set(40)
        await nextFrame()
        expect(element.style.transform).toBe("translateX(40px) scale(2)")
    })

    it("reads bound values at render time rather than caching them", async () => {
        const element = document.createElement("div")
        const width = motionValue(100)
        styleEffect(element, { width })

        width.set(150)
        width.set(200)
        await nextFrame()
        expect(element.style.width).toBe("200px")

        // No per-value cache on the state
        expect(styleEffect.state(element)).not.toHaveProperty("latest")
    })

    it("sets styles after styleEffect is applied", async () => {
        const element = document.createElement("div")

        // Create motion values
        const width = motionValue("100px")
        const height = motionValue(101)
        const color = motionValue("red")
        const testVar = motionValue(100)

        // Apply style effect
        styleEffect(element, {
            width,
            height,
            color,
            "--test-var": testVar,
        })

        await nextFrame()

        // Verify styles are set
        expect(element.style.width).toBe("100px")
        expect(element.style.height).toBe("101px")
        expect(element.style.color).toBe("red")
        expect(element.style.getPropertyValue("--test-var")).toBe("100")
    })

    it("updates styles when motion values change", async () => {
        const element = document.createElement("div")

        // Create motion values
        const width = motionValue("100px")
        const color = motionValue("red")
        const testVar = motionValue(100)

        // Apply style effect
        styleEffect(element, {
            width,
            color,
            "--test-var": testVar,
        })

        await nextFrame()

        // Verify initial styles
        expect(element.style.width).toBe("100px")
        expect(element.style.color).toBe("red")
        expect(element.style.getPropertyValue("--test-var")).toBe("100")

        // Change motion values
        width.set("200px")
        color.set("blue")
        testVar.set(200)

        // Updates should be scheduled for the next frame render
        // Styles should not have changed yet
        expect(element.style.width).toBe("100px")
        expect(element.style.color).toBe("red")
        expect(element.style.getPropertyValue("--test-var")).toBe("100")

        await nextFrame()

        // Verify styles are updated
        expect(element.style.width).toBe("200px")
        expect(element.style.color).toBe("blue")
        expect(element.style.getPropertyValue("--test-var")).toBe("200")
    })

    it("supports independent transform values", async () => {
        const element = document.createElement("div")

        // Create motion values
        const x = motionValue("100%")
        const transformPerspective = motionValue(500)
        const scaleY = motionValue(2)

        // Apply style effect
        styleEffect(element, {
            x,
            transformPerspective,
            scaleY,
        })

        await nextFrame()

        // Verify initial styles
        expect(element.style.transform).toBe(
            "perspective(500px) translateX(100%) scaleY(2)"
        )

        // Change motion values
        x.set("50%")
        transformPerspective.set(1000)
        scaleY.set(1.5)

        // Updates should be scheduled for the next frame render
        // Styles should not have changed yet
        expect(element.style.transform).toBe(
            "perspective(500px) translateX(100%) scaleY(2)"
        )

        await nextFrame()

        // Verify styles are updated
        expect(element.style.transform).toBe(
            "perspective(1000px) translateX(50%) scaleY(1.5)"
        )
    })

    it("only updates transform style once per frame", async () => {
        const element = document.createElement("div")

        // Create motion values
        const x = motionValue("100%")
        const y = motionValue("0%")
        const scale = motionValue(1)

        // Mock the transform setter
        const originalSetter = Object.getOwnPropertyDescriptor(
            CSSStyleDeclaration.prototype,
            "transform"
        )?.set

        const mockSetter = jest.fn()
        Object.defineProperty(element.style, "transform", {
            set: mockSetter,
            configurable: true,
        })

        // Apply style effect
        styleEffect(element, {
            x,
            y,
            scale,
        })

        await nextFrame()

        // Should be called once for initial values
        expect(mockSetter).toHaveBeenCalledTimes(1)
        mockSetter.mockClear()

        // Change multiple motion values in the same frame
        x.set("50%")
        y.set("25%")
        scale.set(2)

        // Should not have been called yet
        expect(mockSetter).not.toHaveBeenCalled()

        await nextFrame()

        // Should only be called once despite multiple value changes
        expect(mockSetter).toHaveBeenCalledTimes(1)

        // Restore original setter
        if (originalSetter) {
            Object.defineProperty(element.style, "transform", {
                set: originalSetter,
                configurable: true,
            })
        }
    })

    it("supports independent transform values split across multiple styleEffects", async () => {
        const element = document.createElement("div")

        // Create motion values
        const x = motionValue("100%")
        const transformPerspective = motionValue(500)
        const scaleY = motionValue(2)

        // Apply style effect
        styleEffect(element, { x })
        styleEffect(element, { transformPerspective, scaleY })

        await nextFrame()

        // Verify initial styles
        expect(element.style.transform).toBe(
            "perspective(500px) translateX(100%) scaleY(2)"
        )

        // Change motion values
        x.set("50%")
        transformPerspective.set(1000)
        scaleY.set(1)

        // Updates should be scheduled for the next frame render
        // Styles should not have changed yet
        expect(element.style.transform).toBe(
            "perspective(500px) translateX(100%) scaleY(2)"
        )

        await nextFrame()

        // Verify styles are updated
        expect(element.style.transform).toBe(
            "perspective(1000px) translateX(50%)"
        )
    })

    it("handles multiple elements", async () => {
        // Create additional elements
        const element = document.createElement("div")
        const element2 = document.createElement("div")

        const margin = motionValue("10px")
        const backgroundColor = motionValue("yellow")

        styleEffect([element, element2], {
            margin,
            backgroundColor,
        })

        await nextFrame()

        expect(element.style.margin).toBe("10px")
        expect(element.style.backgroundColor).toBe("yellow")
        expect(element2.style.margin).toBe("10px")
        expect(element2.style.backgroundColor).toBe("yellow")

        margin.set("20px")
        backgroundColor.set("green")

        await nextFrame()

        expect(element.style.margin).toBe("20px")
        expect(element.style.backgroundColor).toBe("green")
    })

    it("returns cleanup function that stops updating styles", async () => {
        const element = document.createElement("div")
        // Create motion values
        const padding = motionValue("5px")
        const opacity = motionValue("0.5")

        // Apply style effect and get cleanup function
        const cleanup = styleEffect(element, {
            padding,
            opacity,
        })

        await nextFrame()

        // Verify initial styles
        expect(element.style.padding).toBe("5px")
        expect(element.style.opacity).toBe("0.5")

        // Change values and verify update on next frame
        padding.set("10px")
        opacity.set("0.8")

        await nextFrame()

        // Verify update happened
        expect(element.style.padding).toBe("10px")
        expect(element.style.opacity).toBe("0.8")

        // Call cleanup function
        cleanup()

        // Change values again
        padding.set("15px")
        opacity.set("1")

        await nextFrame()

        // Verify styles didn't change after cleanup
        expect(element.style.padding).toBe("10px")
        expect(element.style.opacity).toBe("0.8")
    })

    it("returns cleanup function that stops updating styles that have already been scheduled", async () => {
        const element = document.createElement("div")

        // Create motion values
        const padding = motionValue("5px")
        const opacity = motionValue("0.5")
        const x = motionValue("0px")
        const y = motionValue("0px")

        // Apply style effect and get cleanup function for the first set of properties
        const cleanup = styleEffect(element, {
            padding,
            opacity,
            x,
        })

        // Apply a second style effect that won't be cleaned up
        styleEffect(element, {
            y,
        })

        await nextFrame()

        // Verify initial styles
        expect(element.style.padding).toBe("5px")
        expect(element.style.opacity).toBe("0.5")
        expect(element.style.transform).toBe("none")

        // Change values and verify update on next frame
        padding.set("10px")
        opacity.set("0.8")
        x.set("20px")
        y.set("30px")

        await nextFrame()

        // Verify update happened
        expect(element.style.padding).toBe("10px")
        expect(element.style.opacity).toBe("0.8")
        expect(element.style.transform).toBe(
            "translateX(20px) translateY(30px)"
        )

        // Change values again
        padding.set("15px")
        opacity.set("1")
        x.set("40px")
        y.set("50px")

        // Call cleanup function
        cleanup()

        // Check that values don't update on the next frame
        await nextFrame()

        // Verify styles didn't change after cleanup for the first style effect
        expect(element.style.padding).toBe("10px")
        expect(element.style.opacity).toBe("0.8")

        // But transform should still update since its style effect wasn't cleaned up
        expect(element.style.transform).toBe(
            "translateX(40px) translateY(50px)"
        )
    })

    it("writes SVG lengths in px, and other styles without a type as given", async () => {
        const element = document.createElement("div")
        styleEffect(element, {
            cx: motionValue(1),
            cy: motionValue(2),
            r: motionValue(3),
            rx: motionValue(4),
            ry: motionValue("5%"),
            flexGrow: motionValue(6),
        })
        await nextFrame()
        expect(element.style).toMatchObject({
            cx: "1px",
            cy: "2px",
            r: "3px",
            rx: "4px",
            ry: "5%",
        })
        expect(String(element.style.flexGrow)).toBe("6")
    })

    it("handles transform origin values", async () => {
        const element = document.createElement("div")

        // Create motion values
        const originX = motionValue("0%")
        const originY = motionValue("100%")
        const originZ = motionValue(100)

        // Apply style effect
        styleEffect(element, {
            originX,
            originY,
            originZ,
        })

        await nextFrame()

        // Verify initial styles
        expect(element.style.transformOrigin).toBe("0% 100% 100px")

        // Change motion values
        originX.set("50%")
        originY.set("50%")
        originZ.set(0)

        await nextFrame()

        // Verify styles are updated
        expect(element.style.transformOrigin).toBe("50% 50% 0px")
    })

    it("uses default values for missing transform origin properties", async () => {
        const element = document.createElement("div")

        // Create motion values with only some origin properties
        const originX = motionValue("25%")

        // Apply style effect
        styleEffect(element, {
            originX,
        })

        await nextFrame()

        // Verify default values are used for missing properties
        expect(element.style.transformOrigin).toBe("25% 50% 0")
    })

    it("combines transform and transform origin values", async () => {
        const element = document.createElement("div")

        // Create motion values
        const x = motionValue("100px")
        const originX = motionValue("0%")
        const originY = motionValue("100%")

        // Apply style effect
        styleEffect(element, {
            x,
            originX,
            originY,
        })

        await nextFrame()

        // Verify both transform and transform origin are set
        expect(element.style.transform).toBe("translateX(100px)")
        expect(element.style.transformOrigin).toBe("0% 100% 0")

        // Change values
        x.set("200px")
        originX.set("50%")
        originY.set("50%")

        await nextFrame()

        // Verify both properties update
        expect(element.style.transform).toBe("translateX(200px)")
        expect(element.style.transformOrigin).toBe("50% 50% 0")
    })

    it("converts numerical transform origin values to percentages", async () => {
        const element = document.createElement("div")

        // Create motion values with numerical values
        const originX = motionValue(0.25)
        const originY = motionValue(0.75)
        const originZ = motionValue(100)

        // Apply style effect
        styleEffect(element, {
            originX,
            originY,
            originZ,
        })

        await nextFrame()

        // Verify numerical values are converted to percentages
        expect(element.style.transformOrigin).toBe("25% 75% 100px")

        // Change to different numerical values
        originX.set(0.5)
        originY.set(0.1)

        await nextFrame()

        // Verify updated values are converted to percentages
        expect(element.style.transformOrigin).toBe("50% 10% 100px")
    })

    it("handles mixed numerical and string transform origin values", async () => {
        const element = document.createElement("div")

        // Create motion values with mixed types
        const originX = motionValue(0.5)
        const originY = motionValue("100%")
        const originZ = motionValue(0)

        // Apply style effect
        styleEffect(element, {
            originX,
            originY,
            originZ,
        })

        await nextFrame()

        // Verify mixed values are handled correctly
        expect(element.style.transformOrigin).toBe("50% 100% 0px")
    })

    it("correctly handles string scale values of zero", async () => {
        const element = document.createElement("div")

        // Create motion values with string scale of zero
        const scale = motionValue("0")
        const scaleX = motionValue("0")
        const scaleY = motionValue("0")

        // Apply style effect
        styleEffect(element, {
            scale,
            scaleX,
            scaleY,
        })

        await nextFrame()

        // scale: "0" should produce scale(0), not be treated as default
        expect(element.style.transform).toBe("scale(0) scaleX(0) scaleY(0)")

        // Change to non-zero values
        scale.set("1")
        scaleX.set("1")
        scaleY.set("1")

        await nextFrame()

        // All values are now default (1), so transform should be "none"
        expect(element.style.transform).toBe("none")
    })
})

describe("styleEffect as an animate() effect", () => {
    // Attached by the animate() element module, imported above
    const test = styleEffect.test!
    const read = styleEffect.read!

    it("claims HTML and SVG elements only", () => {
        expect(test(document.createElement("div"))).toBe(true)
        expect(
            test(document.createElementNS("http://www.w3.org/2000/svg", "rect"))
        ).toBe(true)
        expect(test({})).toBe(false)
        expect(test("div")).toBe(false)
        expect(test(null)).toBe(false)
    })

    it("reads styles, CSS variables and transforms from the element", () => {
        const element = document.createElement("div")
        element.style.width = "50px"
        element.style.backgroundColor = "rgb(255, 0, 0)"
        element.style.setProperty("--progress", "0.5")
        // Browsers report computed transforms as a matrix
        element.style.transform = "matrix(2, 0, 0, 2, 20, 0)"

        expect(read(element, "width")).toBe("50px")
        expect(read(element, "backgroundColor")).toBe("rgb(255, 0, 0)")
        expect(read(element, "--progress")).toBe("0.5")
        expect(read(element, "x")).toBe(20)
        expect(read(element, "scale")).toBe(2)
        expect(read(element, "rotate")).toBe(0)
    })

    it("returns 0 for styles the browser can't report", () => {
        const element = document.createElement("div")

        expect(read(element, "notAStyle")).toBe(0)
    })

    it("exposes bound motion values via get", () => {
        const element = document.createElement("div")
        const width = motionValue("10px")

        expect(styleEffect.get(element, "width")).toBeUndefined()

        styleEffect(element, { width })

        expect(styleEffect.get(element, "width")).toBe(width)
    })

    it("keeps a rebound value when the previous binding is cleaned up", () => {
        const element = document.createElement("div")
        const width = motionValue("10px")
        const replacement = motionValue("20px")

        const cleanup = styleEffect(element, { width })
        styleEffect(element, { width: replacement })
        cleanup()

        expect(styleEffect.get(element, "width")).toBe(replacement)
    })
    it("writes none once an animation that ended at its defaults stops", async () => {
        const element = document.createElement("div")
        const x = motionValue(100)
        styleEffect(element, { x })
        await nextFrame()
        expect(element.style.transform).toBe("translateX(100px)")

        /**
         * An animation, like a WAAPI one, that writes its final value
         * and only then completes, with no write after it.
         */
        let complete: VoidFunction = () => {}
        x.start((onComplete) => {
            complete = onComplete
            return { stop: () => {} } as any
        })
        x.set(0)
        await nextFrame()
        expect(element.style.transform).not.toBe("none")

        complete()
        await nextFrame()
        await nextFrame()
        expect(element.style.transform).toBe("none")
    })
})
