/** @jest-environment node */
import resolve from "@rollup/plugin-node-resolve"
import { readFileSync } from "fs"
import { join } from "path"
import { rollup } from "rollup"

/**
 * `motion` components fetch their layout and drag code when a component
 * first needs it. That only makes the first load smaller if no file of the
 * first load shares a module with that code.
 *
 * Bundles the built packages through their package.json exports, so
 * run `yarn build` first.
 */
jest.setTimeout(60000)

const lazyOnly =
    /create-projection-node|projection\/(geometry\/delta-|animation\/)|VisualElementDragControls|gestures\/pan\/|components\/Reorder\//

/**
 * The same, for a first load that has Reorder's own files.
 */
const fetchedOnly =
    /create-projection-node|projection\/(geometry\/delta-|animation\/)|VisualElementDragControls|gestures\/pan\//

async function firstLoadModules(code: string) {
    const bundle = await rollup({
        input: "entry",
        external: ["react", "react-dom", "react/jsx-runtime"],
        onwarn: () => {},
        plugins: [
            {
                name: "entry",
                resolveId: (id) => (id === "entry" ? id : null),
                load: (id) => (id === "entry" ? code : null),
            },
            resolve({ rootDir: __dirname }),
        ],
    })
    const { output } = await bundle.generate({ format: "es", dir: "out" })
    const chunks: Record<string, any> = {}
    for (const chunk of output) chunks[chunk.fileName] = chunk

    const first = new Set<string>()
    const walk = (fileName: string) => {
        if (first.has(fileName)) return
        first.add(fileName)
        chunks[fileName].imports
            .filter((name: string) => chunks[name])
            .forEach(walk)
    }
    walk(output.find((chunk: any) => chunk.isEntry)!.fileName)

    const modules: string[] = []
    let firstCode = ""
    for (const fileName of first) {
        firstCode += chunks[fileName].code
        for (const [id, info] of Object.entries<any>(
            chunks[fileName].modules
        )) {
            info.renderedLength && modules.push(id)
        }
    }
    return { modules, code: firstCode, chunkCount: output.length }
}

describe("motion first load", () => {
    test.each([
        `import { motion } from "motion/react"; export const D = motion.div`,
        `import * as motion from "motion/react-client"; export const D = motion.div`,
    ])("has no layout, drag or reorder modules: %s", async (code) => {
        const { modules, chunkCount } = await firstLoadModules(code)

        expect(chunkCount).toBeGreaterThan(1)
        expect(modules.length).toBeGreaterThan(50)
        expect(modules.filter((id) => lazyOnly.test(id))).toEqual([])
    })

    /**
     * The React side of layout animations is in the first load, so a
     * component takes part in a layout change without rendering again once
     * the projection code arrives. What it does with a projection node can
     * only run once there is one, so that arrives with the node.
     */
    test("has no code that drives a projection node", async () => {
        const { code } = await firstLoadModules(
            `import { motion } from "motion/react"; export const D = motion.div`
        )

        expect(code).toMatch(/getSnapshotBeforeUpdate/)
        expect(
            code.match(
                /\b(willUpdate|registerSharedNode|relegate|promote|scheduleCheckAfterUnmount)\(/g
            )
        ).toBeNull()
    })

    /**
     * An `exit` animation only runs for a component that something keeps
     * mounted after React would remove it. So its feature arrives with
     * AnimatePresence, or with PresenceContext for a component that stands
     * in for AnimatePresence, not with every motion component.
     */
    test("has the exit feature only with AnimatePresence or PresenceContext", async () => {
        const hasExit = async (code: string) =>
            (await firstLoadModules(code)).modules.some((id) =>
                /features\/animation\/exit/.test(id)
            )

        expect(
            await hasExit(
                `import { motion } from "motion/react"; export const D = motion.div`
            )
        ).toBe(false)
        expect(
            await hasExit(
                `export { motion, AnimatePresence } from "motion/react"`
            )
        ).toBe(true)
        expect(
            await hasExit(
                `export { motion, PresenceContext } from "motion/react"`
            )
        ).toBe(true)
    })

    /**
     * Reorder renders motion components that fetch drag and layout, so its
     * own files must not share a module with the code they fetch. A map of
     * drag controls kept in the file of the class that makes them once put
     * the class in every first load with Reorder.Board.
     */
    test("Reorder has no drag or projection modules", async () => {
        const { modules, chunkCount } = await firstLoadModules(
            `export { Reorder } from "motion/react"`
        )

        expect(chunkCount).toBeGreaterThan(1)
        expect(modules.some((id) => /components\/Reorder\//.test(id))).toBe(
            true
        )
        expect(modules.filter((id) => fetchedOnly.test(id))).toEqual([])
    })

    /**
     * webpack keeps a whole namespace object when a module copies one of its
     * members into a local binding, such as `const motion = ns.motion`. With
     * `Reorder` in that namespace, drag code joins every first load.
     */
    test("motion/react re-exports motion without a local binding", () => {
        const source = readFileSync(
            join(__dirname, "../../dist/es/react.mjs"),
            "utf8"
        ).replace(/^\s*\/\/.*$/gm, "")
        expect(source).not.toMatch(/=\s*\w+\.(motion|Reorder)\b/)
        expect(source).toMatch(
            /export \{[^}]*\bmotion\b[^}]*\} from 'framer-motion\/async'/
        )
    })
})
