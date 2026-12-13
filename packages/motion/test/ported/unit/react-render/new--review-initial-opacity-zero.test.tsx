/**
 * Review R2: spec 30 acceptance #4 and #6 require `initial={{ opacity: 0 }}`
 * to render `opacity: 0` (client and server). The rewrite renders 0.001
 * (a WP03 choice noted in WAVE-NOTES), so server HTML and first-render
 * styles differ from the spec. Either the spec or the code must change.
 */
import "../../helpers/preload-features"
import { renderToString } from "react-dom/server"
import { motion } from "motion/react"
import { render } from "../../helpers/jest-setup"

describe("initial opacity 0", () => {
    test("first render has inline opacity 0 (spec 30 #4)", () => {
        const { container } = render(
            <motion.div initial={{ opacity: 0, x: 10 }} />
        )
        expect((container.firstChild as HTMLElement).style.opacity).toBe("0")
    })

    test("server render contains opacity:0 (spec 30 #6)", () => {
        const html = renderToString(
            <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
            />
        )
        expect(html).toMatch(/opacity:0[;"]/)
    })
})
