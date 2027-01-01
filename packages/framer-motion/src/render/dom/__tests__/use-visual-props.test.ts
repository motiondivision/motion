import { renderHook } from "@testing-library/react"
import { motionValue } from "motion-dom"
import { useVisualProps } from "../use-visual-props"

const useHTMLProps = (props: any, latestValues: any) =>
    useVisualProps(props, latestValues, "div", false)

const useSVGProps = (props: any, latestValues: any, tagName: string) =>
    useVisualProps(props, latestValues, tagName, true)

describe("useVisualProps for HTML", () => {
    test("should return correct styles for element", () => {
        const { result } = renderHook(() =>
            useHTMLProps(
                {
                    style: {
                        x: motionValue(1),
                        y: motionValue(2),
                    },
                },
                {
                    x: 3,
                }
            )
        )

        expect(result.current).toEqual({
            style: {
                transform: "translateX(3px)",
            },
        })
    })

    test("should disable hardware acceleration in isStatic mode", () => {
        const { result } = renderHook(() =>
            useHTMLProps(
                {
                    style: {
                        x: motionValue(1),
                        y: motionValue(2),
                    },
                },
                {
                    x: 3,
                }
            )
        )

        expect(result.current).toEqual({
            style: {
                transform: "translateX(3px)",
            },
        })
    })

    test("should generate new styles when a new visualState object is passed", () => {
        const initialState = { x: 100 } as any

        const { result, rerender } = renderHook(
            ({ state }: any) => useHTMLProps({}, state),
            { initialProps: { state: initialState } }
        )

        const a = result.current.style
        rerender({ state: initialState })
        const b = result.current.style
        rerender({ state: { x: 200 } })
        const c = result.current.style

        expect(a).toEqual(b)
        expect(a).not.toEqual(c)
        expect(a).toEqual({
            transform: "translateX(100px)",
        })
        expect(c).toEqual({
            transform: "translateX(200px)",
        })
    })

    test("should generate the correct props when drag is enabled", () => {
        const { result } = renderHook(() =>
            useHTMLProps({ drag: true }, { x: 3 })
        )

        expect(result.current).toEqual({
            draggable: false,
            style: {
                transform: "translateX(3px)",
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none",
                touchAction: "none",
            },
        })

        const { result: resultX } = renderHook(() =>
            useHTMLProps({ drag: "x" }, { x: 3 })
        )

        expect(resultX.current).toEqual({
            draggable: false,
            style: {
                transform: "translateX(3px)",
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none",
                touchAction: "pan-y",
            },
        })

        const { result: resultY } = renderHook(() =>
            useHTMLProps({ drag: "y" }, { x: 3 })
        )

        expect(resultY.current).toEqual({
            draggable: false,
            style: {
                transform: "translateX(3px)",
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none",
                touchAction: "pan-x",
            },
        })
    })
})

describe("useVisualProps for SVG", () => {
    test("should return correct styles for element", () => {
        const { result } = renderHook(() =>
            useSVGProps(
                {
                    attrX: 1,
                    attrY: motionValue(5),
                    attrScale: 3,
                    cx: 2,
                    style: {
                        x: 3,
                        scale: 4,
                    },
                } as any,
                {
                    attrX: 6,
                    attrY: 10,
                    attrScale: 4,
                    cx: 7,
                    x: 8,
                    scale: 9,
                },
                "path"
            )
        )

        expect(result.current).toStrictEqual({
            x: "6px",
            y: "10px",
            scale: "4",
            cx: "7",
            style: {
                transform: "translateX(8px) scale(9)",
                transformBox: "fill-box",
                transformOrigin: "50% 50%",
            },
        })
    })

    test("should return correct styles for element with pathLength", () => {
        const { result } = renderHook(() =>
            useSVGProps(
                { style: {} } as any,
                {
                    pathLength: 0.5,
                },
                "path"
            )
        )

        // Uses unitless values to avoid Safari zoom bug
        expect(result.current).toStrictEqual({
            pathLength: "1",
            strokeDasharray: "0.5 0.5",
            style: {},
        })
    })

    test("should correctly remove props as motionvalues", () => {
        const { result } = renderHook(() =>
            useSVGProps({ y: motionValue(2) } as any, { attrY: 3 }, "path")
        )

        expect(result.current).toStrictEqual({
            y: "3px",
            style: {},
        })
    })

    test("should keep offsetDistance as CSS style, not SVG attribute", () => {
        const { result } = renderHook(() =>
            useSVGProps(
                { style: {} } as any,
                {
                    offsetDistance: "50%",
                    offsetPath: "path('M 0 0 L 100 100')",
                },
                "circle"
            )
        )

        expect(result.current).toStrictEqual({
            style: {
                offsetDistance: "50%",
                offsetPath: "path('M 0 0 L 100 100')",
            },
        })
    })

    test("should keep all CSS motion path properties as styles", () => {
        const { result } = renderHook(() =>
            useSVGProps(
                { style: {} } as any,
                {
                    offsetDistance: "25%",
                    offsetPath: "path('M 0 0 L 100 100')",
                    offsetRotate: "auto",
                    offsetAnchor: "center",
                },
                "rect"
            )
        )

        expect(result.current).toStrictEqual({
            style: {
                offsetDistance: "25%",
                offsetPath: "path('M 0 0 L 100 100')",
                offsetRotate: "auto",
                offsetAnchor: "center",
            },
        })
    })

    test("reflects style prop changes between renders", () => {
        const visualState = { x: 8 }
        const { result, rerender } = renderHook(
            ({ style }) => useSVGProps({ style } as any, visualState, "rect"),
            { initialProps: { style: { fill: "red", x: 8 } as any } }
        )

        expect(result.current.style).toEqual({
            fill: "red",
            transform: "translateX(8px)",
            transformBox: "fill-box",
            transformOrigin: "50% 50%",
        })

        rerender({ style: { fill: "blue", x: 8 } })

        expect(result.current.style).toEqual({
            fill: "blue",
            transform: "translateX(8px)",
            transformBox: "fill-box",
            transformOrigin: "50% 50%",
        })
    })
})
