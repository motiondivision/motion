/** @jest-environment node */
import { build } from "esbuild"
import { gzipSync } from "zlib"

/**
 * A bundler that writes one file can't fetch a feature later, so the code
 * a `motion` component from `motion/react` would fetch goes in the file.
 * esbuild also wraps every module that code shares with the rest of the
 * file in a lazy initialiser, whatever the app imports from the entry.
 *
 * `motion/react-sync` is the same API with components that bundle their
 * features, so a one-file build has nothing to fetch or wrap.
 *
 * Bundles the built packages through their package.json exports, so
 * run `yarn build` first.
 */
jest.setTimeout(30000)

async function oneFile(code: string, minify = true) {
    const result = await build({
        stdin: { contents: code, resolveDir: __dirname, loader: "js" },
        bundle: true,
        minify,
        write: false,
        metafile: true,
        format: "esm",
        platform: "browser",
        external: ["react", "react-dom", "react/jsx-runtime"],
        define: { "process.env.NODE_ENV": '"production"' },
        logLevel: "silent",
    })
    return {
        code: result.outputFiles[0].text,
        exports: Object.values(result.metafile.outputs)[0].exports.sort(),
    }
}

const gzip = (code: string) => gzipSync(code).length

/**
 * Even with splitting enabled, esbuild can put the projection code
 * shared with dynamic feature imports into a hook's initial graph.
 */
test.each(["useInView", "useMotionValueEvent"])(
    "motion/react-sync keeps %s small with esbuild splitting",
    async (hook) => {
        const { outputFiles } = await build({
            stdin: {
                contents: `export { ${hook} } from "motion/react-sync"`,
                resolveDir: __dirname,
            },
            bundle: true,
            splitting: true,
            outdir: "out",
            minify: true,
            write: false,
            format: "esm",
            external: ["react", "react-dom", "react/jsx-runtime"],
            define: { "process.env.NODE_ENV": '"production"' },
        })
        expect(outputFiles).toHaveLength(1)
        expect(outputFiles[0].text).toContain(hook)
        expect(gzip(outputFiles[0].text)).toBeLessThan(1000)
    }
)

describe("motion/react-sync in a one-file bundle", () => {
    test.each([
        ["motion", `export const D = entry.motion.div`, 3000],
        [
            "m with LazyMotion",
            `export const D = [entry.m.div, entry.LazyMotion, entry.domAnimation]`,
            1500,
        ],
    ])("%s has no lazy module wrappers, and is smaller", async (_, use, saving) => {
        const code = (entry: string) => `import * as entry from "${entry}"; ${use}`

        const wrapped = /__esm\(/
        expect((await oneFile(code("motion/react"), false)).code).toMatch(wrapped)
        expect(
            (await oneFile(code("motion/react-sync"), false)).code
        ).not.toMatch(wrapped)

        const fetched = await oneFile(code("motion/react"))
        const sync = await oneFile(code("motion/react-sync"))
        expect(gzip(fetched.code) - gzip(sync.code)).toBeGreaterThan(saving)
    })

    test("has every export of motion/react", async () => {
        const all = (entry: string) => oneFile(`export * from "${entry}"`)

        expect((await all("motion/react-sync")).exports).toEqual(
            (await all("motion/react")).exports
        )
    })
})
