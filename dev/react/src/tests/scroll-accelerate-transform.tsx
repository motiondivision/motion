import { motion, useMotionValue, useScroll, useTransform } from "framer-motion"
import * as React from "react"

/**
 * Parallax: transforms that follow scroll progress, alone and alongside
 * another transform and opacity, and one with a transformTemplate, which
 * keeps it on the main thread, and one that also animates x without the
 * timeline, which can't share its animation. Also one whose range
 * changes after mount, one beside an x that's set from JS, one whose y
 * is removed and one whose useScroll options change.
 */
export const App = () => {
    const { scrollYProgress } = useScroll()
    const y = useTransform(scrollYProgress, [0, 1], [0, 200])
    const x = useTransform(scrollYProgress, [0, 1], [0, 100])
    const rotate = useTransform(scrollYProgress, [0, 1], [0, 90])
    const opacity = useTransform(scrollYProgress, [0, 1], [1, 0.5])
    const [to, setTo] = React.useState(100)
    ;(window as any).setTo = setTo
    const [isOn, setIsOn] = React.useState(false)
    ;(window as any).turnOn = () => setIsOn(true)
    const [hasY, setHasY] = React.useState(true)
    ;(window as any).removeY = () => setHasY(false)
    const [hasOffset, setHasOffset] = React.useState(false)
    ;(window as any).addOffset = () => setHasOffset(true)
    const offsetProgress = useScroll(
        hasOffset ? { offset: ["start start", "center center"] } : {}
    ).scrollYProgress
    const offsetY = useTransform(offsetProgress, [0, 1], [0, 200])
    const measured = useTransform(scrollYProgress, [0, 1], [0, to])
    const written = useMotionValue(0)
    ;(window as any).setWritten = (v: number) => written.set(v)

    return (
        <>
            <div style={spacer} />
            <div style={spacer} />
            <div style={spacer} />
            <motion.div id="y" style={{ ...box, y }} />
            <motion.div
                id="combined"
                style={{ ...box, left: 150, x, rotate, opacity, scale: 0.5 }}
            />
            <motion.div
                id="template"
                style={{ ...box, left: 300, y }}
                transformTemplate={(_, generated) => generated}
            />
            <motion.div
                id="animated"
                style={{ ...box, left: 450, y }}
                animate={{ x: 100 }}
                transition={{ delay: 0.5, duration: 0.2 }}
            />
            <motion.div
                id="measured"
                style={{ ...box, left: 600, y: measured }}
            />
            <motion.div
                id="toggled"
                style={{ ...box, top: 300, y }}
                animate={isOn ? { x: 200 } : undefined}
            />
            <motion.div
                id="removable"
                style={{ ...box, top: 300, left: 150, y: hasY ? y : undefined }}
            />
            <motion.div
                id="offset"
                style={{ ...box, top: 300, left: 300, y: offsetY }}
            />
            <motion.div
                id="offset-opacity"
                style={{ ...box, top: 300, left: 450, opacity: offsetProgress }}
            />
            <motion.div
                id="written"
                style={{ ...box, top: 150, y, x: written }}
            />
        </>
    )
}

const spacer = { height: "100vh" }
const box: React.CSSProperties = {
    position: "fixed",
    top: 0,
    left: 0,
    width: 100,
    height: 100,
    background: "red",
}
