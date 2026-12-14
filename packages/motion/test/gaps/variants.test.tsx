import { act, render } from "@testing-library/react"
import { motion } from "motion/react"

/**
 * Variants, as in Motion 15 (react1.js probe, section 2).
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("Variant children after a re-render", () => {
    test("only mounted children animate, with their latest props", async () => {
        const events: string[] = []
        const parent = {
            hidden: { opacity: 0 },
            show: {
                opacity: 1,
                transition: {
                    when: "beforeChildren",
                    staggerChildren: 0.1,
                    duration: 0.1,
                },
            },
        }
        const child = {
            hidden: { x: -10 },
            show: { x: 0, transition: { duration: 0.1 } },
        }
        const { rerender } = render(
            <motion.div variants={parent} initial="hidden" animate="show">
                {[0, 1, 2].map((i) => (
                    <motion.div
                        key={i}
                        variants={child}
                        onAnimationStart={() => events.push("old" + i)}
                        onAnimationComplete={() => events.push("old done")}
                    />
                ))}
            </motion.div>
        )
        await act(() => wait(400))
        events.length = 0

        const p2 = {
            a: { opacity: 0 },
            b: {
                opacity: 1,
                transition: {
                    delayChildren: 0.2,
                    staggerChildren: 0.1,
                    staggerDirection: -1,
                },
            },
        }
        rerender(
            <motion.div variants={p2} initial="a" animate="b">
                {[0, 1].map((i) => (
                    <motion.div
                        key={i}
                        variants={child}
                        onAnimationStart={() => events.push("c" + i)}
                    />
                ))}
                <motion.div inherit={false} variants={child} initial="hidden" />
            </motion.div>
        )
        await act(() => wait(600))
        expect(events).toEqual(["c0", "c1", "c0", "c1"])
    })
})
