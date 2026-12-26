import { join } from "path"

/**
 * The CommonJS build can't fetch code in a way that makes a first load
 * smaller, so its `motion` components have layout and drag from the start.
 * A test that renders a component and uses it at once then works as it
 * does with the components of earlier versions.
 *
 * Reads the built packages, so run `yarn build` first.
 */
const dist = join(__dirname, "../../../framer-motion/dist/cjs")

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { act, createElement } = require("react")
const { createRoot } = require("react-dom/client")

describe("motion components in the CommonJS build", () => {
    test("have layout and drag when they first render", () => {
        const { motion, preloadFeatures } = require(join(dist, "async.js"))
        const client = require(join(dist, "async-client.js"))
        const { visualElementStore } = require("motion-dom")

        const container = document.createElement("div")
        document.body.appendChild(container)
        const root = createRoot(container)

        act(() =>
            root.render(
                createElement(
                    motion.div,
                    { id: "parent", layout: true },
                    createElement(motion.div, { id: "drag", drag: true }),
                    createElement(client.span, { id: "client", drag: true })
                )
            )
        )

        const parent = visualElementStore.get(container.firstChild)
        const drag = visualElementStore.get(container.querySelector("#drag"))

        expect(parent.projection.instance === container.firstChild).toBe(true)
        expect(drag.projection.parent === parent.projection).toBe(true)
        expect(drag.features.drag.isMounted).toBe(true)
        expect(
            visualElementStore.get(container.querySelector("#client")).features
                .drag.isMounted
        ).toBe(true)
        expect(preloadFeatures()).toBeInstanceOf(Promise)

        act(() => root.unmount())
    })
})
