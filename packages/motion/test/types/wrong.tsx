/**
 * Wrong usages Motion 15's types reject: each must stay a type error.
 */
import * as React from "react"
import {
    motion,
    animate,
    useSpring,
    AnimatePresence,
    useMotionValue,
    useAnimationControls,
} from "motion/react"
declare const el: HTMLElement
export const A = () => (
    <>
        {/* @ts-expect-error */}
        <motion.div animate={{ x: true }} />
        {/* @ts-expect-error */}
        <motion.div transition={{ durration: 1 }} />
        {/* @ts-expect-error */}
        <motion.div whileHover={5} />
        {/* @ts-expect-error */}
        <motion.div drag="z" />
        {/* @ts-expect-error */}
        <motion.div layout="foo" />
        {/* @ts-expect-error */}
        <motion.div onTap={(e, info) => info.foo} />
        {/* @ts-expect-error */}
        <motion.div style={{ x: {} }} />
        {/* @ts-expect-error */}
        <AnimatePresence mode="foo" />
        {/* @ts-expect-error */}
        <motion.div variants={{ a: 1 }} />
        {/* @ts-expect-error */}
        <motion.div transition={{ type: "bouncy" }} />
        {/* @ts-expect-error */}
        <motion.div exit={true} />
        {/* @ts-expect-error */}
        <motion.div viewport={{ amount: "most" }} />
        {/* @ts-expect-error */}
        <motion.button type="submit" href="x" />
    </>
)
// @ts-expect-error
animate(0, 100, { ease: "bogus" })
// @ts-expect-error
animate(el, { x: 1 }, { repeatType: "bounce" })
// @ts-expect-error
animate(0, "100px")
export function H() {
    // @ts-expect-error
    useSpring(0).set("a")
    // @ts-expect-error
    useMotionValue(0).set("a")
    return null
}

export function Controls() {
    const controls = useAnimationControls()
    controls.start("a")
    controls.start({ x: 1, transition: { duration: 1 } }, { delay: 1 })
    // @ts-expect-error
    controls.start({ x: true })
    // @ts-expect-error
    controls.start(5)
    // @ts-expect-error
    controls.set({ opacity: {} })
    return null
}
