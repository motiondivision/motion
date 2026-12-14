import { defineConfig } from "vitest/config"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const ownPkg = path.resolve(here, "../..")

/**
 * What the public specifiers ("motion", "motion/react", ...) resolve to:
 *
 * - default: this package's TypeScript sources (src/<entry>.ts), no build needed.
 * - MOTION_TEST_TARGET=dist: this package's built files, through its
 *   package.json "exports" ("import" condition). Run `yarn build` first.
 * - MOTION_PKG=<dir>: another package directory with the same exports.
 */
const pkgDir = process.env.MOTION_PKG
    ? path.resolve(process.env.MOTION_PKG)
    : ownPkg
const useSrc =
    !process.env.MOTION_PKG && process.env.MOTION_TEST_TARGET !== "dist"

const entries: Record<string, string> = {
    motion: "index",
    "motion/mini": "mini",
    "motion/react": "react",
    "motion/react-m": "react-m",
    "motion/react-mini": "react-mini",
    "motion/react-client": "react-client",
    "motion/react-sync": "react-sync",
    "motion/react-animate-view": "react-animate-view",
}

function entryFile(specifier: string) {
    if (useSrc) return path.join(ownPkg, "src", entries[specifier] + ".ts")
    const pkg = JSON.parse(
        fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")
    )
    const sub = "." + specifier.slice("motion".length)
    let target = pkg.exports?.[sub]
    if (target && typeof target === "object") {
        target =
            target.import ?? target.module ?? target.default ?? target.require
        if (target && typeof target === "object") target = target.default
    }
    if (!target && sub === ".") target = pkg.module ?? pkg.main
    if (!target) throw new Error(`${pkgDir} does not export "${sub}"`)
    const file = path.join(pkgDir, target)
    if (!fs.existsSync(file))
        throw new Error(`${file} is missing: build the package first`)
    return file
}

// Longest specifiers first so "motion" does not swallow "motion/react".
const alias = Object.keys(entries)
    .sort((a, b) => b.length - a.length)
    .map((s) => ({
        find: new RegExp(`^${s.replace("/", "\\/")}$`),
        replacement: entryFile(s),
    }))

const motion15 = path.resolve(here, "../projection/motion15")
const projectionUnit = path.resolve(here, "../projection/unit.ts")

const shared = {
    globals: true,
    environment: "jsdom",
    testTimeout: 20000,
    server: {
        deps: {
            // Process the package under test through Vite so that React is
            // deduplicated with the tests' own copy.
            inline: [pkgDir, /[\\/]motion[\\/]/],
        },
    },
}

export default defineConfig({
    root: here,
    esbuild: { jsx: "automatic" },
    resolve: {
        alias,
        dedupe: ["react", "react-dom"],
    },
    test: {
        ...shared,
        projects: [
            {
                extends: true,
                test: {
                    name: "react",
                    include: ["unit/react-*/**/*.test.{ts,tsx}"],
                    setupFiles: [path.join(here, "helpers/setup-react.ts")],
                },
            },
            {
                extends: true,
                test: {
                    name: "dom",
                    include: ["unit/**/*.test.{ts,tsx}"],
                    exclude: ["unit/react-*/**", "**/node_modules/**"],
                    setupFiles: [path.join(here, "helpers/setup-dom.ts")],
                },
            },
            {
                // Motion 15 parity tests (test/gaps).
                extends: true,
                test: {
                    name: "gaps",
                    dir: path.resolve(here, "../gaps"),
                    include: ["**/*.test.{ts,tsx}"],
                    setupFiles: [path.join(here, "helpers/setup-react.ts")],
                },
            },
            {
                /**
                 * Motion 15's projection unit tests, unchanged
                 * (test/projection/motion15): their relative imports
                 * resolve to test/projection/unit.ts, over the layout core.
                 */
                extends: true,
                plugins: [
                    {
                        name: "motion15-projection",
                        enforce: "pre",
                        resolveId: (source: string, importer?: string) =>
                            importer?.includes(motion15) &&
                            source.startsWith(".")
                                ? projectionUnit
                                : null,
                    },
                ],
                test: {
                    name: "projection",
                    dir: motion15,
                    include: ["**/*.test.ts"],
                    setupFiles: [path.resolve(here, "../projection/setup.ts")],
                },
            },
            {
                // Motion+ contract tests (test/plus).
                extends: true,
                test: {
                    name: "plus",
                    dir: path.resolve(here, "../plus"),
                    include: ["**/*.test.{ts,tsx}"],
                    setupFiles: [path.join(here, "helpers/setup-react.ts")],
                },
            },
        ],
    },
})
