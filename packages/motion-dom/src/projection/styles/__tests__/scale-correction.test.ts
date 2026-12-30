import { correctBorderRadius, pixelsToPercent } from "../scale-border-radius"
import { correctBoxShadow } from "../scale-box-shadow"

interface TestNode {
    target?: { x: { min: number; max: number }; y: { min: number; max: number } }
    projectionDelta?: {
        x: { scale: number; translate: number; origin: number; originPoint: number }
        y: { scale: number; translate: number; origin: number; originPoint: number }
    }
    treeScale?: { x: number; y: number }
}

function createTestNode(): TestNode {
    return {}
}

describe("pixelsToPercent", () => {
    test("Correctly converts pixels to percent", () => {
        expect(pixelsToPercent(10, { min: 300, max: 500 })).toEqual(5)
    })

    test("return 0 when max === min", () => {
        expect(pixelsToPercent(10, { min: 300, max: 300 })).toEqual(0)
    })
})

describe("correctBorderRadius", () => {
    let node: TestNode
    beforeEach(() => {
        node = createTestNode()
    })

    test("Leave non-pixel values alone", () => {
        node.target = {
            x: { min: 0, max: 0 },
            y: { min: 0, max: 0 },
        }
        expect(correctBorderRadius.correct("20%", node)).toBe("20%")
    })

    test("Correctly scales number values by converting them to percentage of the viewport box", () => {
        node.target = {
            x: { min: 0, max: 100 },
            y: { min: 0, max: 200 },
        }
        expect(correctBorderRadius.correct(20, node)).toBe("20% 10%")
    })

    test("Correctly scales pixel values by converting them to percentage of the viewport box", () => {
        node.target = {
            x: { min: 0, max: 100 },
            y: { min: 0, max: 200 },
        }
        expect(correctBorderRadius.correct("50px", node)).toBe("50% 25%")
    })
})

describe("correctBoxShadow", () => {
    let node: TestNode
    beforeEach(() => {
        node = createTestNode()
        node.projectionDelta = {
            x: { scale: 0.5, translate: 0, origin: 0, originPoint: 0 },
            y: { scale: 0.5, translate: 0, origin: 0, originPoint: 0 },
        }
    })

    test("Correctly scales box shadow", () => {
        node.treeScale = {
            x: 1,
            y: 1,
        }
        expect(correctBoxShadow.correct("5px 10px 20px 40px #000", node)).toBe(
            "10px 20px 40px 80px rgba(0, 0, 0, 1)"
        )
    })

    test("Correctly scales box shadow when the tree is scaled", () => {
        node.treeScale = {
            x: 0.5,
            y: 0.5,
        }
        expect(correctBoxShadow.correct("10px 10px 10px 10px #000", node)).toBe(
            "40px 40px 40px 40px rgba(0, 0, 0, 1)"
        )
    })

    test("Correctly scale box shadow with CSS variables", () => {
        node.treeScale = {
            x: 1,
            y: 1,
        }
        expect(
            correctBoxShadow.correct(
                "10px 10px 10px 10px var(--token-c8953278-7b3-4177-a0fa-f3cda39afd50, rgba(0, 0, 0, 1))",
                node
            )
        ).toBe(
            "20px 20px 20px 20px var(--token-c8953278-7b3-4177-a0fa-f3cda39afd50, rgba(0, 0, 0, 1))"
        )

        // TODO: Only supports a single shadow
        expect(
            correctBoxShadow.correct(
                "10px 10px 10px 10px rgba(0, 0, 0, 1), 0px 0px 0px 4px var(--token-c8953278-7b3-4177-a0fa-f3cda39afd50, #333)",
                node
            )
        ).toBe(
            "10px 10px 10px 10px rgba(0, 0, 0, 1), 0px 0px 0px 4px var(--token-c8953278-7b3-4177-a0fa-f3cda39afd50, #333)"
        )
    })

    test("Keeps the color of a shadow, wherever it's written", () => {
        node.treeScale = { x: 1, y: 1 }
        const expectShadow = (shadow: string, corrected: string) => {
            expect(correctBoxShadow.correct(shadow, node)).toBe(corrected)
            expect(correctBoxShadow.correct(shadow, node)).toBe(corrected)
        }
        expectShadow(
            "rgba(255, 0, 0, 0.5) 1px 2px 4px",
            "rgba(255, 0, 0, 0.5) 2px 4px 8px"
        )
        expectShadow(
            "1px 2px hsla(120, 50%, 50%, 0.4)",
            "2px 4px hsla(120, 50%, 50%, 0.4)"
        )
        expectShadow("1px 2px 3px red", "2px 4px 6px red")
    })

    test("Parses an unchanged shadow once across frames", () => {
        const complex = require("../../../value/types/complex")
        const analyse = jest.spyOn(complex, "analyseComplexValue")
        node.treeScale = { x: 1, y: 1 }

        const shadow = "2px 4px 8px 1px #000"
        expect(correctBoxShadow.correct(shadow, node)).toBe(
            "4px 8px 16px 2px rgba(0, 0, 0, 1)"
        )

        // Each frame scales the shadow's own values, not the last result
        node.projectionDelta!.x.scale = 0.25
        node.projectionDelta!.y.scale = 0.25
        expect(correctBoxShadow.correct(shadow, node)).toBe(
            "8px 16px 32px 4px rgba(0, 0, 0, 1)"
        )
        expect(correctBoxShadow.correct(shadow, node)).toBe(
            "8px 16px 32px 4px rgba(0, 0, 0, 1)"
        )
        expect(analyse).toHaveBeenCalledTimes(1)

        expect(correctBoxShadow.correct("1px 1px 1px 1px #fff", node)).toBe(
            "4px 4px 4px 4px rgba(255, 255, 255, 1)"
        )
        expect(analyse).toHaveBeenCalledTimes(2)
        analyse.mockRestore()
    })
})

describe("scaleCorrectors registry", () => {
    test("starts empty until projection is loaded", () => {
        jest.isolateModules(() => {
            const { scaleCorrectors } = require("../scale-correction")
            expect(scaleCorrectors).toEqual({})
        })
    })

    test("loading the projection node registers the default correctors", () => {
        jest.isolateModules(() => {
            const { scaleCorrectors } = require("../scale-correction")
            require("../../node/HTMLProjectionNode")
            const radius = require("../scale-border-radius").correctBorderRadius
            const shadow = require("../scale-box-shadow").correctBoxShadow

            expect(scaleCorrectors).toEqual({
                borderRadius: {
                    ...radius,
                    applyTo: [
                        "borderTopLeftRadius",
                        "borderTopRightRadius",
                        "borderBottomRightRadius",
                        "borderBottomLeftRadius",
                    ],
                },
                borderTopLeftRadius: radius,
                borderTopRightRadius: radius,
                borderBottomLeftRadius: radius,
                borderBottomRightRadius: radius,
                boxShadow: shadow,
            })
        })
    })

    test("loading the projection node doesn't overwrite user correctors", () => {
        jest.isolateModules(() => {
            const {
                scaleCorrectors,
                addScaleCorrector,
            } = require("../scale-correction")
            const boxShadow = { correct: () => "none" }
            const customProperty = { correct: (v: string) => v }
            addScaleCorrector({ boxShadow, "--custom": customProperty })

            require("../../node/HTMLProjectionNode")

            expect(scaleCorrectors.boxShadow).toBe(boxShadow)
            expect(scaleCorrectors["--custom"]).toBe(customProperty)
            expect(customProperty).toEqual(
                expect.objectContaining({ isCSSVariable: true })
            )
            expect(scaleCorrectors.borderRadius).toBeDefined()
        })
    })
})
