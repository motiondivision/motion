import { HTMLVisualElement, motionValue } from "motion-dom"
import { act } from "react"
import { domAnimation, LazyMotion, m } from "../../.."
import { render } from "../../../jest.setup"
import { useAnimationControls as useLazyControls } from "../../../m"
import { animationControls } from "../animation-controls"
import { useAnimationControls } from "../use-animation"

function createElement(x: number) {
    const element = new HTMLVisualElement({
        props: { variants: { visible: { x } } },
        presenceContext: null,
        visualState: { latestValues: {} },
    })
    element.mount(document.createElement("div"))
    return element
}

describe("animation controls", () => {
    test("drives manual hook subscribers without any features", async () => {
        let controls!: ReturnType<typeof useAnimationControls>
        const Component = () => {
            controls = useAnimationControls()
            return null
        }
        render(<Component />)
        const parent = createElement(10)
        const unsubscribe = controls.subscribe(parent)

        expect(parent.animationState).toBeUndefined()
        controls.set("visible")
        expect(parent.getValue("x")!.get()).toBe(10)
        await controls.start({ x: 15 }, { duration: 0.01 })
        expect(parent.getValue("x")!.get()).toBe(15)
        unsubscribe()
        parent.unmount()
    })

    test("standalone controls drive manual subscribers without an animation feature", async () => {
        const controls = animationControls()
        const unmount = controls.mount()
        const parent = createElement(10)
        const child = createElement(20)
        parent.variantChildren!.add(child)
        const unsubscribe = controls.subscribe(parent)

        expect(parent.animationState).toBeUndefined()
        expect(child.animationState).toBeUndefined()
        controls.set("visible")
        expect(parent.getValue("x")!.get()).toBe(10)
        expect(child.getValue("x")!.get()).toBe(20)
        await controls.start({ x: 15 }, { duration: 0.01 })
        expect(parent.getValue("x")!.get()).toBe(15)

        unsubscribe()
        controls.set({ x: 30 })
        expect(parent.getValue("x")!.get()).toBe(15)
        unmount()
        child.unmount()
        parent.unmount()
    })

    test("uses the animation feature once it loads and stops every subscriber", async () => {
        const x = motionValue(0)
        const y = motionValue(0)
        let controls!: ReturnType<typeof useAnimationControls>
        let resolve!: (features: typeof domAnimation) => void
        const features = new Promise<typeof domAnimation>((r) => (resolve = r))
        const Component = () => {
            controls = useLazyControls()
            return (
                <LazyMotion features={() => features}>
                    <m.div animate={controls} style={{ x }} />
                    <m.div animate={controls} style={{ x: y }} />
                </LazyMotion>
            )
        }

        render(<Component />)
        controls.set({ x: 5 })
        expect([x.get(), y.get()]).toEqual([0, 0])
        await expect(controls.start({ x: 5 })).resolves.toEqual([])

        await act(async () => resolve(domAnimation))
        controls.set({ x: 10 })
        expect([x.get(), y.get()]).toEqual([10, 10])

        await controls.start(
            { x: 20, transition: { duration: 60 } },
            { duration: 0.01 }
        )
        expect([x.get(), y.get()]).toEqual([20, 20])

        controls.start({ x: 30 }, { duration: 60 })
        expect(x.isAnimating() && y.isAnimating()).toBe(true)
        controls.stop()
        expect(x.isAnimating() || y.isAnimating()).toBe(false)
    })
})
