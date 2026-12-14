import { render } from "@testing-library/react"
import { useEffect } from "react"
import { renderToString } from "react-dom/server"
import { AnimatePresence } from "motion/react"
import { vi } from "vitest"

type Mode = "sync" | "wait" | "popLayout"

describe("AnimatePresence mode changes, as in Motion 15", () => {
    test("changing mode keeps the child's DOM node", () => {
        const App = ({ mode }: { mode: Mode }) => (
            <div style={{ position: "relative" }}>
                <AnimatePresence mode={mode}>
                    <div key="a" id="a">
                        child
                    </div>
                </AnimatePresence>
            </div>
        )
        const { container, rerender } = render(<App mode="sync" />)
        const node = container.querySelector("#a")
        rerender(<App mode="popLayout" />)
        expect(container.querySelector("#a")).toBe(node)
        rerender(<App mode="wait" />)
        expect(container.querySelector("#a")).toBe(node)
        rerender(<App mode="sync" />)
        expect(container.querySelector("#a")).toBe(node)
    })

    test("changing mode doesn't remount a function component child, or warn about its ref", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        let mounts = 0
        const Stateful = () => {
            useEffect(() => {
                mounts++
            }, [])
            return <span>x</span>
        }
        const App = ({ mode }: { mode: Mode }) => (
            <AnimatePresence mode={mode}>
                <Stateful key="s" />
            </AnimatePresence>
        )
        const { rerender } = render(<App mode="sync" />)
        rerender(<App mode="popLayout" />)
        rerender(<App mode="wait" />)
        expect(mounts).toBe(1)
        expect(
            error.mock.calls.some((c) =>
                String(c[0]).includes("Function components cannot be given refs")
            )
        ).toBe(false)
        error.mockRestore()
    })
})

describe("AnimatePresence server rendering", () => {
    test("popLayout doesn't warn about useLayoutEffect on the server", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const g = globalThis as any
        const saved = g.document
        delete g.document
        try {
            renderToString(
                <AnimatePresence mode="popLayout">
                    <div key="a" />
                </AnimatePresence>
            )
        } finally {
            g.document = saved
        }
        expect(
            error.mock.calls.some((c) =>
                String(c[0]).includes("useLayoutEffect does nothing on the server")
            )
        ).toBe(false)
        error.mockRestore()
    })
})
