import { AnimatePresence, motion } from "framer-motion"
import { useState } from "react"

/**
 * A layoutId element crosses from page a to page b and crossfades. 150ms
 * in, the target moves down 40px (as when an image above it loads), which
 * starts a new layout animation. The crossfade should carry on.
 *
 * Records the longest time the arriving box's opacity stood still before
 * reaching 1, and the leaving box's opacity 1.2s in.
 */
const slow = { duration: 2, ease: "linear" } as const

function measure(done: (held: number, exit: number) => void) {
    const start = performance.now()
    let last: number | undefined
    let since = start
    let held = 0
    let exit = 1
    const tick = () => {
        const b = document.getElementById("b")
        if (b) {
            const opacity = Number(getComputedStyle(b).opacity)
            const now = performance.now()
            if (opacity !== last || opacity === 1) since = now
            if (now - since > held) held = now - since
            last = opacity
        }
        const a = document.getElementById("a")
        if (a && performance.now() - start < 1200) {
            exit = Number(getComputedStyle(a).opacity)
        }
        performance.now() - start < 2800
            ? requestAnimationFrame(tick)
            : done(held, exit)
    }
    requestAnimationFrame(tick)
}

export const App = () => {
    const [page, setPage] = useState("a")
    const [lower, setLower] = useState(0)
    const [result, setResult] = useState("")

    return (
        <div>
            <style>{`
                .page { position: fixed; inset: 0; }
                .box { position: absolute; border-radius: 8px; }
                #a { left: 600px; top: 420px; width: 80px; height: 80px; background: #e11; }
                #b { left: 120px; top: 120px; width: 240px; height: 240px; background: #11e; }
                #bar { position: fixed; left: 16px; bottom: 16px; z-index: 1; }
            `}</style>
            <p id="bar">
                <button
                    id="go"
                    onClick={() => {
                        setPage("b")
                        setTimeout(() => setLower(40), 150)
                        measure((held, exit) =>
                            setResult(`${Math.round(held)} ${exit.toFixed(2)}`)
                        )
                    }}
                >
                    change page
                </button>
                <span id="out">{result}</span>
            </p>
            <AnimatePresence initial={false}>
                <motion.div
                    key={page}
                    className="page"
                    exit={{ x: 0 }}
                    transition={slow}
                >
                    <motion.div
                        layoutId="box"
                        id={page}
                        className="box"
                        transition={slow}
                        style={page === "b" ? { top: 120 + lower } : undefined}
                    />
                </motion.div>
            </AnimatePresence>
        </div>
    )
}
