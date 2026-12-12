// Ported from packages/framer-motion/src/motion/utils/__tests__/use-motion-ref.test.tsx
import "../../helpers/preload-features"
import * as React from "react"
import { useRef } from "react"
import { motion } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("useMotionRef", () => {
    it("should call external ref callback with element on mount", () => {
        const refCallback = vi.fn()

        const Component = () => {
            return <motion.div ref={refCallback} />
        }

        render(<Component />)

        expect(refCallback).toHaveBeenCalledTimes(1)
        expect(refCallback).toHaveBeenCalledWith(expect.any(HTMLElement))
    })

    it("should call external ref callback with null on unmount", () => {
        const refCallback = vi.fn()

        const Component = () => {
            return <motion.div ref={refCallback} />
        }

        const { unmount } = render(<Component />)

        // Clear previous calls
        refCallback.mockClear()

        unmount()

        expect(refCallback).toHaveBeenCalledTimes(1)
        expect(refCallback).toHaveBeenCalledWith(null)
    })

    it("should call cleanup function on unmount when ref returns one (React 19)", () => {
        const cleanup = vi.fn()
        const refCallback = vi.fn(() => cleanup)

        const Component = () => {
            return <motion.div ref={refCallback} />
        }

        const { unmount } = render(<Component />)

        expect(refCallback).toHaveBeenCalledTimes(1)
        expect(refCallback).toHaveBeenCalledWith(expect.any(HTMLElement))

        refCallback.mockClear()

        unmount()

        // Cleanup should be called, ref should NOT be called with null
        expect(cleanup).toHaveBeenCalledTimes(1)
        expect(refCallback).not.toHaveBeenCalledWith(null)
    })

    it("should handle RefObject refs correctly", () => {
        const Component = () => {
            const ref = useRef<HTMLDivElement>(null)
            return <motion.div ref={ref} />
        }

        const { unmount } = render(<Component />)

        // Should not throw on mount or unmount
        expect(() => unmount()).not.toThrow()
    })

    it("should handle mixed ref types in motion components", () => {
        const refCallback = vi.fn()

        const Component = ({ useCallback }: { useCallback: boolean }) => {
            const refObject = useRef<HTMLDivElement>(null)
            return <motion.div ref={useCallback ? refCallback : refObject} />
        }

        const { rerender } = render(<Component useCallback={true} />)

        expect(refCallback).toHaveBeenCalledWith(expect.any(HTMLElement))

        // Should handle transition between ref types without errors
        expect(() => rerender(<Component useCallback={false} />)).not.toThrow()
    })

    it("should work with forwardRef components", () => {
        const cleanup = vi.fn()
        const refCallback = vi.fn(() => cleanup)

        const ForwardedComponent = React.forwardRef<HTMLDivElement>(
            (props, ref) => {
                return <motion.div ref={ref} {...props} />
            }
        )

        const Component = () => {
            return <ForwardedComponent ref={refCallback} />
        }

        const { unmount } = render(<Component />)

        expect(refCallback).toHaveBeenCalledWith(expect.any(HTMLElement))

        refCallback.mockClear()

        unmount()

        expect(cleanup).toHaveBeenCalledTimes(1)
        expect(refCallback).not.toHaveBeenCalledWith(null)
    })
})
