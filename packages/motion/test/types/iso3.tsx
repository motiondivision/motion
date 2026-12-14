/**
 * Wrong usages that Motion 15's types reject (evaluation H1). Each line
 * after a `@ts-expect-error` must be a type error.
 */
import { motion, animate } from "motion/react"

export const A = () => (
    <motion.div
        // @ts-expect-error a number is not an animation target
        animate={123}
        // @ts-expect-error a string is not a transition
        transition="fast"
    />
)

// Its own element: TypeScript skips the unknown-prop check on an element
// whose props have other errors.
// @ts-expect-error not a prop of motion.div
export const B = () => <motion.div notAProp />

// @ts-expect-error duration is a number
animate("div", { x: 100 }, { duration: "long" })
