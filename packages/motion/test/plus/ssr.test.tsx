// @vitest-environment node
/**
 * Motion+ contract: server rendering (S50 A.4 §13, B.6, B.16). Acceptance
 * tests #1 and #2.
 */
import { createElement, lazy, Suspense } from "react"
import { renderToString } from "react-dom/server"

describe("server", () => {
    test("#2 motion and motion/react import with no DOM globals", async () => {
        expect(typeof window).toBe("undefined")
        expect(typeof document).toBe("undefined")
        expect(typeof IntersectionObserver).toBe("undefined")
        const motion = await import("motion")
        const react = await import("motion/react")
        expect(typeof motion.animate).toBe("function")
        expect(typeof react.motion.div).toBe("object")
        expect(motion.isHTMLElement({})).toBe(false)
        expect(motion.motionValue(1).get()).toBe(1)
    })

    test("#1 PresenceContext initial: false renders the animate state", async () => {
        const { motion, PresenceContext } = await import("motion/react")
        const html = renderToString(
            <PresenceContext.Provider
                value={{
                    id: "",
                    initial: false,
                    isPresent: true,
                    register: () => () => {},
                }}
            >
                <motion.div
                    data-testid="fallback"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                >
                    Loading...
                </motion.div>
            </PresenceContext.Provider>
        )
        expect(html).toContain('data-testid="fallback" style="opacity:1"')
    })

    test("#70 same through a lazy node and AnimatePresence initial={false}", async () => {
        const { motion, AnimatePresence } = await import("motion/react")
        const Fallback = () => (
            <motion.div
                data-testid="fallback"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
            />
        )
        const html = renderToString(
            <AnimatePresence initial={false}>
                <Fallback key="f" />
            </AnimatePresence>
        )
        expect(html).toContain('data-testid="fallback" style="opacity:1"')

        const Lazy = lazy(async () => ({ default: Fallback }))
        expect(() =>
            renderToString(
                createElement(Suspense, { fallback: null }, <Lazy />)
            )
        ).not.toThrow()
    })

    test("§58 useIsomorphicLayoutEffect does not warn on the server", async () => {
        const { useIsomorphicLayoutEffect } = await import("motion/react")
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const Component = () => {
            useIsomorphicLayoutEffect(() => {})
            return null
        }
        renderToString(<Component />)
        expect(error).not.toHaveBeenCalled()
        error.mockRestore()
    })

    test("B.6 isHTMLElement without HTMLElement returns false", async () => {
        const { isHTMLElement } = await import("motion")
        expect(isHTMLElement({ nodeType: 1 })).toBe(false)
        expect(isHTMLElement(null)).toBe(false)
    })
})
