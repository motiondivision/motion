import { render } from "@testing-library/react"
import { forwardRef } from "react"
import * as react from "motion/react"
import { m, motion } from "motion/react"
import { vi } from "vitest"

describe("motion(Component), as in Motion 15", () => {
    test("motion() and m() are callable and warn once that they are deprecated", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        const Inner = forwardRef<HTMLElement, any>((props, ref) => (
            <i ref={ref} {...props} />
        ))
        const Legacy = (motion as any)(Inner)
        const LegacyM = (m as any)(Inner)
        const { container } = render(
            <>
                <Legacy id="a" initial={{ opacity: 0.5 }} />
                <LegacyM id="b" style={{ opacity: 0.25 }} />
            </>
        )
        expect(container.querySelector("#a")).toHaveStyle("opacity: 0.5")
        expect(container.querySelector("#b")).toHaveStyle("opacity: 0.25")
        expect(react.isMotionComponent(Legacy)).toBe(true)
        const deprecations = warn.mock.calls.filter((c) =>
            String(c[0]).includes(
                "motion() is deprecated. Use motion.create() instead."
            )
        )
        expect(deprecations.length).toBe(1)
        expect(typeof motion.div).toBe("object")
        expect(motion.div).toBe(motion.div)
        warn.mockRestore()
    })

    test("domMin and MotionContext are exported", () => {
        const r = react as any
        expect(Object.keys(r.domMin).sort()).toEqual(
            ["animation", "exit", "renderer"].sort()
        )
        expect(r.MotionContext.Provider).toBeDefined()
    })
})
