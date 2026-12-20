import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"

/**
 * Two pages slide past each other, and a layoutId box crosses from the
 * old page to the new. While both boxes show, they're drawn in one place,
 * even though the pages' x runs as an accelerated transform.
 *
 * The pages slide for longer than the box moves, so once the box is done
 * the pages can go back to the compositor.
 *
 * The page is changed outside the click, as after a fetch.
 */
const slow = { duration: 1.5, ease: "easeOut" } as const

const Pages = () => {
    const [page, setPage] = useState("a")

    return (
        <div>
            <style>{`
                .page { position: fixed; inset: 0; }
                .box { position: absolute; border-radius: 8px; }
                #a { left: 600px; top: 420px; width: 80px; height: 80px; background: #e11; }
                #b { left: 120px; top: 120px; width: 240px; height: 240px; background: #11e; }
                #go { position: fixed; left: 16px; bottom: 16px; z-index: 1; }
            `}</style>
            <button
                id="go"
                onClick={() =>
                    setTimeout(() => setPage(page === "a" ? "b" : "a"))
                }
            >
                change page
            </button>
            <AnimatePresence initial={false}>
                <motion.div
                    key={page}
                    className="page"
                    initial={{ x: 200 }}
                    animate={{ x: 0 }}
                    exit={{ x: -200 }}
                    transition={{ ...slow, x: { duration: 3 } }}
                >
                    <motion.div
                        layoutId="box"
                        id={page}
                        className="box"
                        transition={slow}
                    />
                </motion.div>
            </AnimatePresence>
        </div>
    )
}

/**
 * StrictMode re-renders the pages as they mount, which moves their x
 * back to the main thread and hides the bug, so they render outside it.
 */
export const App = () => {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const container = ref.current!
        if (container.childElementCount) return
        createRoot(container).render(<Pages />)
    }, [])
    return <div ref={ref} />
}
