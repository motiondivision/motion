import { render } from "@testing-library/react"
import { useEffect } from "react"
import { useAnimate } from "motion/react-mini"
import "../../helpers/waapi-setup"

describe("useAnimate (mini)", () => {
    test("scopes selectors to the scope element and keeps its identity", () => {
        const animate = Element.prototype.animate as any
        const pairs: any[] = []
        const Component = () => {
            const [scope, scopedAnimate] = useAnimate()
            pairs.push([scope, scopedAnimate])
            useEffect(() => {
                scopedAnimate("li", { opacity: [0, 1] }, { duration: 0.1 })
            }, [])
            return (
                <ul ref={scope}>
                    <li id="a" />
                    <li id="b" />
                </ul>
            )
        }
        const { rerender } = render(
            <>
                <Component />
                <li id="outside" />
            </>
        )
        rerender(
            <>
                <Component />
                <li id="outside" />
            </>
        )
        const targets = animate.mock.instances.map((el: Element) => el.id)
        expect(targets).toContain("a")
        expect(targets).toContain("b")
        expect(targets).not.toContain("outside")
        expect(pairs[0][0]).toBe(pairs[pairs.length - 1][0])
        expect(pairs[0][1]).toBe(pairs[pairs.length - 1][1])
    })

    test("stops running animations on unmount", () => {
        const stopped: string[] = []
        ;(Element.prototype.animate as any).mockImplementation(() => ({
            playState: "running",
            cancel: () => stopped.push("cancel"),
            commitStyles: () => stopped.push("commit"),
        }))
        const Component = () => {
            const [scope, animate] = useAnimate()
            useEffect(() => {
                animate(scope.current, { opacity: [0, 1] }, { duration: 10 })
            }, [])
            return <div ref={scope} />
        }
        const { unmount } = render(<Component />)
        stopped.length = 0
        unmount()
        expect(stopped).toEqual(["commit", "cancel"])
    })

    test("type as a string is an error", () => {
        const div = document.createElement("div")
        let error: any
        const Component = () => {
            const [, animate] = useAnimate()
            useEffect(() => {
                try {
                    animate(div, { opacity: 1 }, { type: "spring" } as any)
                } catch (e) {
                    error = e
                }
            }, [])
            return null
        }
        render(<Component />)
        expect(error.message).toContain(
            `Mini animate() doesn't support "type" as a string.`
        )
    })
})
