import { calcInset } from "../inset"

const svgNamespace = "http://www.w3.org/2000/svg"

const createSVG = (tagName: string, parent: Element) =>
    parent.appendChild(
        document.createElementNS(svgNamespace, tagName)
    ) as SVGGraphicsElement

const mockRect = (element: Element, left: number, top: number) => {
    element.getBoundingClientRect = () => ({ left, top } as DOMRect)
}

describe("calcInset", () => {
    /**
     * An SVG with a shape, at any number of groups deep. jsdom doesn't make
     * shapes SVGGraphicsElements, or measure them.
     */
    const createShape = (numGroups: number) => {
        const container = document.createElement("div")
        const svg = createSVG("svg", container)
        let parent: Element = svg
        for (let i = 0; i < numGroups; i++) parent = createSVG("g", parent)

        const shape = createSVG("rect", parent)
        Object.setPrototypeOf(shape, SVGGraphicsElement.prototype)
        shape.getBBox = () => ({ x: 10, y: 20 } as DOMRect)

        /**
         * Throw if the shape's parent is read over and over, so a loop that
         * never leaves the shape fails the test rather than hanging it.
         */
        let reads = 0
        Object.defineProperty(shape, "parentNode", {
            get: () => {
                if (reads++ > 10) throw new Error("Stuck on the shape")
                return parent
            },
        })

        mockRect(container, 100, 200)
        mockRect(svg, 105, 207)

        return { container, shape }
    }

    test("Measures a shape directly inside an <svg>", () => {
        const { container, shape } = createShape(0)
        expect(calcInset(shape, container)).toEqual({ x: 15, y: 27 })
    })

    test("Measures a shape inside groups", () => {
        for (const numGroups of [1, 3]) {
            const { container, shape } = createShape(numGroups)
            expect(calcInset(shape, container)).toEqual({ x: 15, y: 27 })
        }
    })
})
