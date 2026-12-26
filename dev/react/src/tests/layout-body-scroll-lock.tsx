import { motion } from "framer-motion"
import { useLayoutEffect, useState } from "react"

export const App = () => {
    const [locked, setLocked] = useState(false)
    const [moved, setMoved] = useState(false)

    useLayoutEffect(() => {
        if (!locked) return
        const { scrollY } = window
        Object.assign(document.body.style, {
            position: "fixed",
            top: `-${scrollY}px`,
            width: "100%",
        })
        return () => {
            Object.assign(document.body.style, {
                position: "",
                top: "",
                width: "",
            })
            window.scrollTo(0, scrollY)
        }
    }, [locked])

    return (
        <>
            <style>{`html { padding-left: 30px } body { margin: 10px }`}</style>
            <div style={{ height: moved ? 1100 : 1000 }} />
            <motion.div
                layout
                id="card"
                style={{ width: 100, height: 80 }}
                transition={{ duration: 1, ease: "linear" }}
            />
            <div style={{ height: 1500 }} />
            <div style={{ position: "fixed", top: 8 }}>
                <button id="toggle" onClick={() => setLocked(!locked)}>
                    {locked ? "Unlock" : "Lock"}
                </button>
                <button id="move" onClick={() => setMoved(true)}>
                    Move
                </button>
            </div>
        </>
    )
}
