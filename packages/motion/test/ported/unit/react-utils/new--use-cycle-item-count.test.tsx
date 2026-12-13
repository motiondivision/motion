/**
 * Review R2 L7: a change in the number of items must not change the
 * length of a hook dependency list (React warns about that).
 */
import { useCycle } from "motion/react"
import { click, render } from "../../helpers/jest-setup"

describe("useCycle with a changing number of items", () => {
    test("no React warning, and cycle uses the latest items", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        let result = ""
        const Component = ({ items }: { items: string[] }) => {
            const [latest, cycle] = useCycle(...items)
            result = latest
            return <div onClick={() => cycle()} />
        }
        const { container, rerender } = render(<Component items={["a", "b"]} />)
        rerender(<Component items={["a", "c", "d"]} />)
        click(container.firstChild as Element)
        expect(result).toBe("c")
        expect(error).not.toHaveBeenCalled()
        error.mockRestore()
    })
})
