import { act } from "react"
import { render } from "../../jest.setup"
import { motion } from "../../render/components/motion"

/**
 * Like the browser, only gives entries for observed elements, and can give
 * several for an element at once.
 */
const instances: MockObserver[] = []

class MockObserver {
    observed = new Set<Element>()
    constructor(
        public callback: IntersectionObserverCallback,
        public options: IntersectionObserverInit
    ) {
        instances.push(this)
    }
    observe(element: Element) {
        this.observed.add(element)
    }
    unobserve(element: Element) {
        this.observed.delete(element)
    }
}

const observing = (element: Element) =>
    instances.filter((instance) => instance.observed.has(element))

const trigger = (target: Element, ...states: boolean[]) =>
    act(async () => {
        for (const instance of observing(target)) {
            instance.callback(
                states.map(
                    (isIntersecting) =>
                        ({
                            target,
                            isIntersecting,
                        } as IntersectionObserverEntry)
                ),
                instance as any
            )
        }
    })

describe("viewport", () => {
    const original = window.IntersectionObserver
    beforeAll(() => {
        window.IntersectionObserver = MockObserver as any
    })
    afterAll(() => {
        window.IntersectionObserver = original
    })

    const setup = (viewport?: any) => {
        const events: string[] = []
        const Component = ({ viewport }: any) => (
            <motion.div
                onViewportEnter={() => events.push("enter")}
                onViewportLeave={() => events.push("leave")}
                viewport={viewport}
            />
        )
        const { container, rerender } = render(
            <Component viewport={viewport} />
        )
        return {
            element: container.firstChild as Element,
            events,
            update: (viewport?: any) =>
                rerender(<Component viewport={viewport} />),
        }
    }

    test("reports each change, and ignores entries that aren't one", async () => {
        const { element, events } = setup()
        await trigger(element, false)
        await trigger(element, true)
        await trigger(element, true)
        await trigger(element, false)
        await trigger(element, true)
        expect(events).toEqual(["enter", "leave", "enter"])
    })

    test("with once, a leave given along with the enter isn't reported", async () => {
        const { element, events, update } = setup({ once: true })
        await trigger(element, true, false)
        expect(events).toEqual(["enter"])
        expect(observing(element)).toHaveLength(0)

        update({ once: true, amount: "all" })
        expect(observing(element)).toHaveLength(0)
    })

    test("gaining once with new options stops an element that has entered", async () => {
        const { element, events, update } = setup()
        await trigger(element, true)
        update({ once: true, amount: "all" })
        expect(observing(element)).toHaveLength(0)
        expect(events).toEqual(["enter"])
    })

    test("observes again when amount, margin or root changes", () => {
        const { element, update } = setup()
        const latest = () => {
            const [observer, ...others] = observing(element)
            expect(others).toHaveLength(0)
            return observer
        }
        const first = latest()
        expect(first.options.threshold).toBe(0)

        update({ amount: "some" })
        update({ amount: "all" })
        expect(latest().options.threshold).toBe(1)

        update({ amount: 0.5 })
        expect(latest().options.threshold).toBe(0.5)

        update({ margin: "10px" })
        expect(latest().options.rootMargin).toBe("10px")

        const root = { current: document.createElement("div") }
        update({ root })
        const withRoot = latest()
        expect(withRoot.options.root).toBe(root.current)

        update({ root, once: true })
        expect(latest()).toBe(withRoot)

        update()
        expect(latest()).toBe(first)
    })
})
