// Ported from packages/framer-motion/src/events/__tests__/use-event.test.tsx
import { fireEvent } from "@testing-library/react"
import { useEffect, useRef } from "react"
import { useDomEvent } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("useDomEvent", () => {
    it("should handle the ref not being set correctly", () => {
        // TODO maybe show a warning too?
        const handler = vi.fn()
        const Component = () => {
            const ref = useRef(null)
            useDomEvent(ref, "pointerdown", handler)
            return <div />
        }
        const { container, rerender } = render(<Component />)
        rerender(<Component />)
        fireEvent.pointerDown(container.firstChild as Element)
        expect(handler).not.toHaveBeenCalled()
    })
    it("should call the handler when the event is fired", () => {
        const handler = vi.fn()
        const Component = () => {
            const ref = useRef(null)
            useDomEvent(ref, "pointerdown", handler)
            return <div ref={ref} />
        }
        const { container, rerender } = render(<Component />)
        rerender(<Component />)
        fireEvent.pointerDown(container.firstChild as Element)
        expect(handler).toHaveBeenCalledTimes(1)
    })

    it("should fire an event on another element in the ref", async () => {
        const handler = vi.fn()
        const promise = new Promise<void>((resolve) => {
            const Component = () => {
                const ref = useRef(document.body)
                useDomEvent(ref, "pointerdown", handler)
                useEffect(resolve)
                return <div />
            }
            const { rerender } = render(<Component />)
            rerender(<Component />)
            fireEvent.pointerDown(document.body)
        })
        await expect(promise).resolves.toEqual(undefined)
        expect(handler).toHaveBeenCalled()
    })
    it("should not fire an event if the component has been unmounted", async () => {
        const handler = vi.fn()
        const promise = new Promise<void>((resolve) => {
            const Component = () => {
                const ref = useRef(document.body)
                useDomEvent(ref, "pointerdown", handler)
                return <div />
            }
            const { rerender, unmount } = render(<Component />)
            rerender(<Component />)
            unmount()
            requestAnimationFrame(() => {
                fireEvent.pointerDown(document.body)
                resolve()
            })
        })
        await expect(promise).resolves.toEqual(undefined)
        expect(handler).not.toHaveBeenCalled()
    })
})
