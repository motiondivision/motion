import { LazyMotion, motion } from "motion/react"
import { Component } from "react"

const loadFeatures = () => import("motion/react").then((m) => m.domAnimation)

export class App extends Component {
    state = { error: "" }

    static getDerivedStateFromError(error: Error) {
        return { error: error.message }
    }

    render() {
        return this.state.error ? (
            <div id="error">{this.state.error}</div>
        ) : (
            <LazyMotion features={loadFeatures} strict>
                <motion.div>Hello world</motion.div>
            </LazyMotion>
        )
    }
}
