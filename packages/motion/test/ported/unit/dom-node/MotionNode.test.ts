// Ported from packages/motion-dom/src/node/__tests__/MotionNode.test.ts
import { styleEffect, frame, motionValue } from "motion"

const nextFrame = () =>
    new Promise<void>((resolve) => frame.postRender(() => resolve()))

/**
 * Counts the writes to each style of an element.
 */
function countWrites(element: HTMLElement | SVGElement) {
    const writes: Record<string, number> = {}
    const { style } = element
    for (const key of ["opacity", "transform", "backgroundColor"]) {
        let value = (style as any)[key]
        Object.defineProperty(style, key, {
            get: () => value,
            set: (v) => {
                writes[key] = (writes[key] || 0) + 1
                value = v
            },
            configurable: true,
        })
    }
    return writes
}

const createVisualElement = (
    Element: typeof HTMLVisualElement | typeof SVGVisualElement,
    latestValues = {},
    props = {}
): VisualElement<any> =>
    new Element(
        { props, presenceContext: null, visualState: { latestValues } },
        {}
    )

describe("MotionNode", () => {
    it("writes only the key that changed", async () => {
        const element = document.createElement("div")
        const opacity = motionValue(1)
        const x = motionValue(0)
        styleEffect(element, { opacity, x })
        await nextFrame()

        const writes = countWrites(element)
        opacity.set(0.5)
        await nextFrame()

        expect(writes).toEqual({ opacity: 1 })
        expect(String(element.style.opacity)).toBe("0.5")
    })

    it("writes a shared key once per frame", async () => {
        const element = document.createElement("div")
        const x = motionValue(0)
        const scale = motionValue(1)
        styleEffect(element, { x, scale })
        await nextFrame()

        const writes = countWrites(element)
        x.set(10)
        scale.set(2)
        await nextFrame()

        expect(writes).toEqual({ transform: 1 })
        expect(element.style.transform).toBe("translateX(10px) scale(2)")
    })
})
