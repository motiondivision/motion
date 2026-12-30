import { LayoutGroup, motion, MotionConfig } from "framer-motion"
import * as React from "react"

/**
 * A slow ancestor layout animation with nested layoutId children whose own
 * shorter layout animation ends first. Once everything settles, the children
 * should have no transform.
 */

const Variants = motion.create(React.Fragment)

const fast = { type: "spring", bounce: 0.2, duration: 0.4 } as const
const slow = { type: "spring", bounce: 0.2, duration: 1.2 } as const

const css = `
.root{position:relative;width:1200px;height:800px}
.slot{display:flex;flex-direction:column;position:absolute;right:230px;top:300px;width:300px;overflow:clip}
.root.moved .slot{right:430px;top:20px;pointer-events:none}
.container{position:relative;width:100%;flex:none}
.card{position:relative;width:300px;height:485px;overflow:hidden;border-radius:18px}
.backing{position:absolute;left:0;top:0;width:300px;height:485px;background:#e8dab8}
.badge{position:absolute;bottom:0;left:45px;width:210px;height:121px;background:#fff}
.art{position:absolute;left:15px;top:15px;width:270px;height:431px;background:#345}
`

function Card() {
    const [hover, setHover] = React.useState(false)
    const variants = hover ? ["base", "hover"] : ["base"]
    const dep = variants.join("-")

    React.useEffect(() => {
        ;(window as any).setHover = setHover
    }, [])

    return (
        <LayoutGroup id="card">
            <Variants animate={variants} initial={false}>
                <MotionConfig transition={fast}>
                    <motion.div
                        id="card"
                        className="card"
                        layoutId="card"
                        layoutDependency={dep}
                    >
                        <motion.div
                            className="backing"
                            layoutId="backing"
                            layoutDependency={dep}
                            style={{ scale: 1 }}
                            variants={{ hover: { scale: 0.95 } }}
                        >
                            <motion.div
                                id="badge"
                                className="badge"
                                layoutId="badge"
                                layoutDependency={dep}
                            />
                            <motion.div
                                id="art"
                                className="art"
                                layoutId="art"
                                layoutDependency={dep}
                            />
                        </motion.div>
                    </motion.div>
                </MotionConfig>
            </Variants>
        </LayoutGroup>
    )
}

export function App() {
    const [moved, setMoved] = React.useState(false)
    const state = moved ? "moved" : "start"

    return (
        <>
            <style>{css}</style>
            <button id="move" onClick={() => setMoved(!moved)}>
                Move
            </button>
            <LayoutGroup id="root">
                <Variants animate={state} initial={false}>
                    <MotionConfig transition={slow}>
                        <motion.div
                            className={"root " + state}
                            layoutId="root"
                            layoutDependency={state}
                        >
                            <motion.div
                                className="slot"
                                layoutId="slot"
                                layoutDependency={state}
                            >
                                <motion.div
                                    className="container"
                                    layoutId="container"
                                    layoutDependency={state}
                                >
                                    <Card />
                                </motion.div>
                            </motion.div>
                        </motion.div>
                    </MotionConfig>
                </Variants>
            </LayoutGroup>
        </>
    )
}
