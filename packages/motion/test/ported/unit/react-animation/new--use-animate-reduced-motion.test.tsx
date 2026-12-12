import "@testing-library/jest-dom"
import { render } from "@testing-library/react"
import { useEffect } from "react"
import { MotionConfig, scopeMotion, useAnimate } from "motion/react"

const wait = () => new Promise((resolve) => setTimeout(resolve, 50))

describe("useAnimate reduced motion on single animations", () => {
    test("MotionConfig reducedMotion makes transforms instant", async () => {
        let element: HTMLDivElement | null = null

        const Component = () => {
            const [scope, animate] = useAnimate()
            useEffect(() => {
                element = scope.current
                animate(scope.current, { x: 100, opacity: [1, 0] }, { duration: 10 })
            }, [])
            return <div ref={scope} />
        }

        render(
            <MotionConfig reducedMotion="always">
                <Component />
            </MotionConfig>
        )
        await wait()

        expect(element!.style.transform).toBe("translateX(100px)")
        expect(Number(element!.style.opacity)).toBeGreaterThan(0)
    })

    test("a scopeMotion() transition overrides MotionConfig", async () => {
        let element: HTMLDivElement | null = null

        const Component = () => {
            const [scope, animate] = useAnimate()
            useEffect(() => {
                element = scope.current
                scopeMotion(
                    () => animate(element!, { x: 100 }, { duration: 10 }),
                    { transition: { reduceMotion: false } }
                )
            }, [])
            return <div ref={scope} />
        }

        render(
            <MotionConfig reducedMotion="always">
                <Component />
            </MotionConfig>
        )
        await wait()

        expect(element!.style.transform).not.toBe("translateX(100px)")
    })

    test("without reduced motion, transforms animate", async () => {
        let element: HTMLDivElement | null = null

        const Component = () => {
            const [scope, animate] = useAnimate()
            useEffect(() => {
                element = scope.current
                animate(scope.current, { x: 100 }, { duration: 10 })
            }, [])
            return <div ref={scope} />
        }

        render(<Component />)
        await wait()

        expect(element!.style.transform).not.toBe("translateX(100px)")
    })
})
