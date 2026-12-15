import { LazyMotion } from "motion/react"
import * as m from "motion/react-m"
import { useState } from "react"

const load = () => import("motion/react").then((mod) => mod.domAnimation)

export const App = () => {
    const controls = m.useAnimationControls()
    const [ready, setReady] = useState(false)

    return (
        <LazyMotion features={load}>
            <m.button
                id="start"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onAnimationComplete={() => setReady(true)}
                disabled={!ready}
                onClick={() =>
                    controls.start({ opacity: 1 }, { duration: 0.1 })
                }
            >
                Start
            </m.button>
            <button id="reset" onClick={() => controls.set({ opacity: 0.25 })}>
                Reset
            </button>
            <m.div id="box" initial={{ opacity: 0.25 }} animate={controls}>
                Target
            </m.div>
        </LazyMotion>
    )
}
