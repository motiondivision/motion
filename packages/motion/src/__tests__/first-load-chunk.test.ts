/** @jest-environment node */
import resolve from "@rollup/plugin-node-resolve"
import replace from "@rollup/plugin-replace"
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

async function firstLoadModules(code: string, env?: string) {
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
            !!env &&
                replace({
                    "process.env.NODE_ENV": JSON.stringify(env),
                    preventAssignment: true,
                }),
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
    test.each(["animateLayout", "animateValue", "animateSingleValue", "drag"])(
        "%s doesn't need to compose element transforms",
        async (name) => {
            const { modules } = await firstLoadModules(
                `export { ${name} } from "motion"`,
                "production"
            )
            expect(modules.length).toBeGreaterThan(0)
            expect(
                modules.filter((id) => id.includes("/TransformAnimation."))
            ).toEqual([])
        }
    )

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
     * A component hands out no animation controls, so the code to pause,
     * seek or change the speed of an animation is only in bundles with code
     * that does, such as animate().
     *
     * An inspector behind __MOTION_INSPECT__ controls the animations of
     * components too. It runs on development builds, which have the code
     * for it.
     */
    test("has playback controls only with code that hands them out", async () => {
        const playback = /animation\/playback|transforms\/retime/
        const hasPlayback = async (code: string, env = "production") =>
            (await firstLoadModules(code, env)).modules.some((id) =>
                playback.test(id)
            )

        for (const code of [
            `import { motion } from "motion/react"; export const D = motion.div`,
            `import * as motion from "motion/react-client"; export const D = motion.div`,
            `import { motion, AnimatePresence, useMotionValue, useTransform, useAnimationControls } from "motion/react"; export const D = [motion.div, AnimatePresence, useMotionValue, useTransform, useAnimationControls]`,
            `import { m, LazyMotion, domAnimation } from "motion/react"; export const D = [m.div, LazyMotion, domAnimation]`,
        ]) {
            expect(await hasPlayback(code)).toBe(false)
            expect(await hasPlayback(code, "development")).toBe(true)
        }

        for (const code of [
            `export { animate } from "motion/react"`,
            `export { useAnimate } from "motion/react"`,
            `export { animate } from "motion"`,
            `export { animateValue } from "motion"`,
            `export { animateTarget } from "motion-dom"`,
            `export { animateMotionValue } from "motion-dom"`,
        ]) {
            expect(await hasPlayback(code)).toBe(true)
        }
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
