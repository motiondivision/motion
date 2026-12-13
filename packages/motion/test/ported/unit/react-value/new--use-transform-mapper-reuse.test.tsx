/**
 * Review R2 L5: useTransform(value, inputRange, outputRange) keeps its
 * mapper while the ranges and options stay the same, and makes a new one
 * when they change.
 */
import { motionValue, useTransform } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("useTransform mapper reuse", () => {
    test("the mapper is made again only when the ranges change", () => {
        const x = motionValue(0.5)
        const mixer = vi.fn(
            (a: number, b: number) => (p: number) => a + (b - a) * p
        )
        let y: any
        const Component = ({ to }: { to: number }) => {
            y = useTransform(x, [0, 1], [0, to], { mixer })
            return null
        }
        const { rerender } = render(<Component to={100} />)
        const made = mixer.mock.calls.length
        expect(y.get()).toBe(50)

        rerender(<Component to={100} />)
        rerender(<Component to={100} />)
        expect(mixer.mock.calls.length).toBe(made)

        rerender(<Component to={200} />)
        expect(mixer.mock.calls.length).toBeGreaterThan(made)
        expect(y.get()).toBe(100)
    })

    test("an output range array changed in place makes a new mapper", () => {
        const x = motionValue(1)
        const output = [0, 10]
        let y: any
        const Component = () => {
            y = useTransform(x, [0, 1], output)
            return null
        }
        const { rerender } = render(<Component />)
        expect(y.get()).toBe(10)
        output[1] = 20
        rerender(<Component />)
        expect(y.get()).toBe(20)
    })
})
