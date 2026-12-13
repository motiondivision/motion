/**
 * Builds dist/ from src/:
 *   dist/es/*.mjs     ESM with shared chunks (one copy of every singleton).
 *                     motion/react fetches drag and layout features from
 *                     dist/es/motion/features/{drag-measure,layout-fetched}.mjs.
 *   dist/cjs/*.js     CommonJS, converted from a second ESM build in which
 *                     every `*.async.ts` module is swapped for its `*.sync.ts`
 *                     sibling, so no feature is fetched (Jest, require()).
 *   dist/motion.js    IIFE for <script>, global `Motion` (motion entry only).
 *   dist/types/       tsc declarations (skip with --no-types).
 *
 * Properties whose names end in a single "_" (e.g. `owner_`) are internal
 * and get mangled to short names. Never read them with a computed key.
 */
import * as esbuild from "esbuild"
import { execFileSync } from "child_process"
import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const dist = path.join(root, "dist")
const args = process.argv.slice(2)
const withTypes = !args.includes("--no-types")

const entries = [
    "index",
    "mini",
    "react",
    "react-client",
    "react-m",
    "react-mini",
    "react-sync",
    "react-animate-view",
]
const clientEntries = new Set([
    "react",
    "react-client",
    "react-m",
    "react-mini",
    "react-sync",
    "react-animate-view",
])
const lazyEntries = {
    "motion/features/layout-fetched": "src/react/features/layout-fetched.ts",
    "motion/features/drag-measure": "src/react/features/drag-measure.ts",
    // Own file, so bundlers can split it from the LazyMotion chunk (`import("motion/react").then((m) => m.domMax)`)
    "motion/features/bundles": "src/react/features/bundles.ts",
}
const entryPoints = [
    ...entries.map((e) => ({ in: `src/${e}.ts`, out: e })),
    ...Object.entries(lazyEntries).map(([out, i]) => ({ in: i, out })),
]

const common = {
    absWorkingDir: root,
    bundle: true,
    packages: "external",
    platform: "neutral",
    target: "es2020",
    jsx: "automatic",
    legalComments: "none",
    mangleProps: /[^_]_$/,
    reserveProps: /^__/,
    logLevel: "warning",
}

// Swap `x.async.ts` for `x.sync.ts` (CommonJS build: no lazy fetches).
const syncSwap = {
    name: "sync-swap",
    setup(build) {
        build.onResolve({ filter: /\.async(\.tsx?)?$/ }, async (a) => {
            const r = await build.resolve(
                a.path.replace(/\.async(\.tsx?)?$/, ".sync$1"),
                {
                    kind: a.kind,
                    resolveDir: a.resolveDir,
                }
            )
            return r.errors.length ? undefined : { path: r.path }
        })
    },
}

/**
 * One `import { ... } from "react"` per file (and per other external).
 * esbuild keeps one statement per source module, and bundlers keep every
 * import statement of an external module, used or not.
 */
const escape = (name) => name.replace(/\$/g, "\\$")

/**
 * True if `name` might be declared in the file besides its import (a
 * parameter, variable, function or class), so another binding can't safely
 * take that name.
 */
const mayDeclare = (code, name) => {
    const n = escape(name)
    return new RegExp(
        `(?:\\b(?:const|let|var|function|class)\\s+|[(,{]\\s*)${n}\\s*[,)}=:]|\\b${n}\\s*=>`
    ).test(code.replace(/^import .*$/gm, ""))
}

/**
 * One `import { ... } from "react"` per file (and per other external).
 * esbuild keeps one statement per source module, with an alias for each
 * repeat (`useRef as useRef2`), and bundlers keep every import statement
 * of an external module and every name in it, used or not. Repeats become
 * the first name where that can't change what a name refers to.
 */
const mergeExternalImports = (file) => {
    const code = fs.readFileSync(file, "utf8")
    const specs = new Map()
    let first = -1
    let out = code.replace(
        /^import \{([^}]*)\} from "([^".][^"]*)";\n/gm,
        (_, names, source, offset) => {
            if (first < 0) first = offset
            const set = specs.get(source) || new Set()
            for (const name of names.split(","))
                name.trim() && set.add(name.trim())
            specs.set(source, set)
            return ""
        }
    )
    if (first < 0) return
    const renames = []
    let merged = ""
    specs.forEach((set, source) => {
        const names = [...set].filter((spec) => {
            const [, imported, local] =
                /^([\w$]+) as ([\w$]+)$/.exec(spec) || []
            if (
                !set.has(imported) ||
                !new RegExp(`^${escape(imported)}\\d+$`).test(local) ||
                mayDeclare(out, imported)
            )
                return true
            renames.push([local, imported])
        })
        merged += `import { ${names.join(", ")} } from "${source}";\n`
    })
    for (const [local, imported] of renames) {
        out = out.replace(new RegExp(`\\b${escape(local)}\\b`, "g"), imported)
    }
    fs.writeFileSync(file, out.slice(0, first) + merged + out.slice(first))
}

const walk = (d) =>
    fs
        .readdirSync(d, { withFileTypes: true })
        .flatMap((f) =>
            f.isDirectory()
                ? walk(path.join(d, f.name))
                : [path.join(d, f.name)]
        )

const prependUseClient = (file) => {
    const code = fs.readFileSync(file, "utf8")
    if (!code.startsWith('"use client"'))
        fs.writeFileSync(file, '"use client";\n' + code)
}

async function buildEsm(outdir, plugins = []) {
    await esbuild.build({
        ...common,
        entryPoints,
        outdir,
        format: "esm",
        splitting: true,
        chunkNames: "chunks/[name]-[hash]",
        outExtension: { ".js": ".mjs" },
        plugins,
    })
    walk(outdir).forEach(mergeExternalImports)
}

async function main() {
    const t = Date.now()
    fs.rmSync(dist, { recursive: true, force: true })

    // 1. ESM
    await buildEsm(path.join(dist, "es"))
    for (const e of clientEntries)
        prependUseClient(path.join(dist, "es", e + ".mjs"))

    // 2. CommonJS, from a sync ESM build
    const tmp = path.join(dist, ".cjs-src")
    await buildEsm(tmp, [syncSwap])
    for (const file of walk(tmp)) {
        const relPath = path.relative(tmp, file)
        let code = fs.readFileSync(file, "utf8")
        if (/\bimport\(/.test(code))
            throw new Error(
                `CommonJS source ${relPath} still has a dynamic import()`
            )
        code = (
            await esbuild.transform(code, {
                format: "cjs",
                target: "es2020",
                legalComments: "none",
            })
        ).code
        code = code.replace(
            /require\((["'])(\.{1,2}\/[^"']+)\.mjs\1\)/g,
            "require($1$2.js$1)"
        )
        const out = path.join(dist, "cjs", relPath.replace(/\.mjs$/, ".js"))
        fs.mkdirSync(path.dirname(out), { recursive: true })
        fs.writeFileSync(out, code)
    }
    fs.rmSync(tmp, { recursive: true, force: true })
    for (const e of clientEntries)
        prependUseClient(path.join(dist, "cjs", e + ".js"))

    // 3. <script> build
    await esbuild.build({
        ...common,
        entryPoints: ["src/index.ts"],
        outfile: path.join(dist, "motion.js"),
        format: "iife",
        globalName: "Motion",
        minify: true,
        define: { "process.env.NODE_ENV": '"production"' },
    })

    // 4. Types
    if (withTypes) {
        execFileSync(
            process.execPath,
            [
                require_resolve("typescript/bin/tsc"),
                "-p",
                "tsconfig.build.json",
            ],
            {
                cwd: root,
                stdio: "inherit",
            }
        )
    }
    console.log(
        `motion: built dist/ in ${((Date.now() - t) / 1000).toFixed(1)}s${
            withTypes ? "" : " (no types)"
        }`
    )
}

function require_resolve(id) {
    return fileURLToPath(import.meta.resolve(id))
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
