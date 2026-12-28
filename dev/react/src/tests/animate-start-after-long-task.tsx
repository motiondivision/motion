import { motion } from "framer-motion"
import { useEffect, useState } from "react"

/**
 * An update that keeps the main thread busy after it starts animations,
 * as a big React update does. The first frame records where the box is.
 */
function LongTask({ open }: { open: boolean }) {
    const [isFirst, setIsFirst] = useState(true)

    useEffect(() => {
        if (isFirst) return setIsFirst(false)

        const end = performance.now() + 150
        while (performance.now() < end) {}

        requestAnimationFrame(() => {
            const box = document.getElementById("box")!
            const output = document.getElementById("first-frame")!
            output.dataset.opacity = getComputedStyle(box).opacity
            output.dataset.height = String(box.getBoundingClientRect().height)
        })
    }, [open])

    return null
}

export const App = () => {
    const [open, setOpen] = useState(true)

    return (
        <>
            <button id="toggle" onClick={() => setOpen(!open)}>
                Toggle
            </button>
            <motion.div
                id="box"
                initial={false}
                animate={{ height: open ? 100 : 0, opacity: open ? 1 : 0 }}
                transition={{ duration: 0.5, ease: "linear" }}
                style={{ width: 100, background: "red", overflow: "hidden" }}
            />
            <LongTask open={open} />
            <div id="first-frame" />
        </>
    )
}
