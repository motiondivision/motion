import { AnimatePresence, motion } from "framer-motion"
import { useState } from "react"

/**
 * A shared element closes while its layout animation runs, and the app
 * re-renders while it animates back. The card has a CSS transition, so
 * its didUpdate sees no layout change and finishes the animation.
 */
export const App = () => {
    const [open, setOpen] = useState(false)
    const [renders, setRenders] = useState(0)

    const run = () => {
        setOpen(true)
        setTimeout(() => setOpen(false), 150)
        setTimeout(() => setRenders((n) => n + 1), 250)
    }

    return (
        <main>
            <p id="renders">{renders}</p>
            <motion.div
                id="card"
                layoutId="card"
                onClick={run}
                style={{
                    width: 240,
                    padding: 16,
                    background: "#333",
                    color: "#fff",
                    transition: "transform 150ms",
                }}
            >
                Card
            </motion.div>
            <AnimatePresence>
                {open && (
                    <motion.div
                        layoutId="card"
                        style={{
                            position: "fixed",
                            top: 80,
                            left: 32,
                            right: 32,
                            height: 400,
                            background: "#555",
                            color: "#fff",
                        }}
                    >
                        Panel
                    </motion.div>
                )}
            </AnimatePresence>
        </main>
    )
}
