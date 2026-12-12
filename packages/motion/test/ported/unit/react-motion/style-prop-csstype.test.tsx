// Ported from packages/framer-motion/src/motion/__tests__/style-prop-csstype.test.tsx
import "../../helpers/preload-features"
import { render } from "@testing-library/react"
import { motion, motionValue } from "motion/react"
import type { MotionStyle } from "motion/react"

/**
 * #4149: csstype 3.2.4 adds a CSS `pathLength` property, which React's
 * CSSProperties picks up. It clashed with Motion's numeric SVG `pathLength`,
 * so MotionStyle failed to type-check with skipLibCheck: false.
 *
 * Add it here as csstype 3.2.4 does, so `yarn typecheck` catches the clash
 * whichever csstype version is installed. The augmentation applies to every
 * file this test config checks.
 */
declare module "csstype" {
    interface StandardLonghandProperties<TLength, TTime> {
        pathLength?: Globals | "none" | (string & {}) | undefined
    }
}

describe("style prop with csstype's CSS pathLength", () => {
    test("pathLength keeps its numeric SVG type", () => {
        const style: MotionStyle = { pathLength: 0.5 }
        const value: MotionStyle = { pathLength: motionValue(0.5) }

        const { container } = render(
            <svg>
                <motion.path style={{ pathLength: 0.5 }} />
                <motion.path style={value} />
            </svg>
        )

        expect(style.pathLength).toBe(0.5)
        expect(container.querySelectorAll("path").length).toBe(2)
    })

    test("still accepts React.CSSProperties", () => {
        const css: React.CSSProperties = { pathLength: "none" }
        const style: MotionStyle = css

        expect(style.pathLength).toBe("none")
    })
})
