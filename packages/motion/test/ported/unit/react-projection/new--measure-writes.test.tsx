import "../../helpers/preload-features"
import { act, useState } from "react"
import { motion } from "motion/react"
import { stepFrames } from "../../helpers/frame-utils"
import { render } from "../../helpers/jest-setup"

/**
 * Measuring an element that shows no transform needs no reset of its
 * transform: a write would make the browser compute styles again before
 * the next read, once per measured element.
 */
let toggle: VoidFunction

function App() {
    const [isOpen, setOpen] = useState(false)
    toggle = () => setOpen((value) => !value)
    const children = []
    for (let i = 0; i < 5; i++) {
        children.push(
            <motion.div
                key={i}
                layout
                style={{ height: isOpen ? 20 : 10 }}
                transition={{ duration: 0.05 }}
            />
        )
    }
    return <div>{children}</div>
}

describe("measuring layout", () => {
    test("writes no transform to elements that show none", async () => {
        render(<App />)
        await stepFrames(20)

        const proto = CSSStyleDeclaration.prototype
        const descriptor = Object.getOwnPropertyDescriptor(proto, "transform")!
        const writes: string[] = []
        Object.defineProperty(proto, "transform", {
            ...descriptor,
            set(value) {
                writes.push(value)
                descriptor.set!.call(this, value)
            },
        })
        try {
            await act(async () => toggle())
        } finally {
            Object.defineProperty(proto, "transform", descriptor)
        }
        expect(writes.filter((v) => v === "none")).toEqual([])
    })
})
