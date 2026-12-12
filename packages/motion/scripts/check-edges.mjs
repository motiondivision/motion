/**
 * Fails when a public name pulls in a module it must never reach.
 *
 * Each rule bundles a tiny entry from src/ with esbuild (tree shaking,
 * metafile) and lists the source files that put bytes into the output.
 * `import()` targets are inlined, unless the rule has `firstLoad`: then they
 * stay external, so modules behind `import()` are allowed.
 *
 *   node scripts/check-edges.mjs          check every rule
 *   node scripts/check-edges.mjs --list   print what each rule reaches
 */
import * as esbuild from "esbuild"
import path from "path"
import { fileURLToPath } from "url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const list = process.argv.includes("--list")

// Lower layers must not reach the hybrid animate, sequences, WAAPI code
// or the mini animate (Motion+ Gallery and FX avoid that weight).
const coreForbidden = [
    /^src\/animation\/animate\//,
    /^src\/animation\/sequence\//,
    /^src\/animation\/NativeAnimation\.ts$/,
    /^src\/animation\/waapi\//,
    /^src\/animation\/mini\//,
]
const coreNames = [
    "JSAnimation",
    "animateMotionValue",
    "HTMLVisualElement",
    "visualElementStore",
    "addStyleValue",
    "adoptElement",
    "getValueTransition",
    "easingDefinitionToFunction",
    "spring",
    "motionValue",
    "frame",
    "inView",
    "resize",
    "styleEffect",
    "MotionValue",
]
const miniForbidden = [
    /^src\/animation\/JSAnimation\.ts$/,
    /^src\/value\//,
    /^src\/animation\/animate\//,
]
// Drag, pan and layout arrive on demand in the base `motion` component.
// The drag lock is shared with press, so it may load first. WAAPI helpers
// may load (acceleration), the NativeAnimation class may not.
const motionForbidden = [
    /^src\/layout\//,
    /^src\/gestures\/drag\/(?!lock\.ts$)/,
    /^src\/gestures\/pan\//,
    /^src\/react\/layout\//,
    /^src\/react\/gestures\/drag/,
    /^src\/view\//,
    /^src\/animation\/sequence\//,
    /^src\/animation\/NativeAnimation\.ts$/,
    /^src\/animation\/mini\//,
]

const rules = [
    ...coreNames.map((name) => ({
        name: `motion: ${name}`,
        code: `export { ${name} } from "./src/index.ts"`,
        forbidden: coreForbidden,
    })),
    {
        name: "motion/mini",
        code: `export * from "./src/mini.ts"`,
        forbidden: miniForbidden,
    },
    {
        name: "motion/react-mini",
        code: `export * from "./src/react-mini.ts"`,
        forbidden: miniForbidden,
    },
    {
        name: "motion/react: motion.div (first load)",
        code: `import { motion } from "./src/react.ts"\nexport const C = motion.div`,
        forbidden: motionForbidden,
        firstLoad: true,
    },
    {
        name: "motion/react: motion.create (first load)",
        code: `export { motion } from "./src/react.ts"`,
        forbidden: motionForbidden,
        firstLoad: true,
    },
]

// Keeps `import()` targets out of the bundle.
const lazyExternal = {
    name: "lazy-external",
    setup(build) {
        build.onResolve({ filter: /.*/ }, (a) =>
            a.kind === "dynamic-import"
                ? { path: a.path, external: true }
                : undefined
        )
    },
}

const reached = async (rule) => {
    const { metafile } = await esbuild.build({
        absWorkingDir: root,
        stdin: {
            contents: rule.code,
            resolveDir: root,
            sourcefile: "entry.ts",
            loader: "ts",
        },
        bundle: true,
        packages: "external",
        platform: "neutral",
        format: "esm",
        target: "es2020",
        jsx: "automatic",
        outfile: "out.js",
        write: false,
        metafile: true,
        logLevel: "silent",
        plugins: rule.firstLoad ? [lazyExternal] : [],
    })
    const files = new Set()
    for (const output of Object.values(metafile.outputs)) {
        for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
            if (bytesInOutput > 0) files.add(file)
        }
    }
    return { files, inputs: metafile.inputs }
}

// Shortest import chain from the entry to `target` (a hint: the chain may
// pass through files that tree shaking drops).
const chain = (inputs, target) => {
    const prev = new Map([["entry.ts", null]])
    const queue = ["entry.ts"]
    while (queue.length) {
        const f = queue.shift()
        if (f === target) break
        for (const i of inputs[f]?.imports ?? []) {
            if (prev.has(i.path) || !inputs[i.path]) continue
            prev.set(i.path, f)
            queue.push(i.path)
        }
    }
    const out = []
    for (let f = target; f; f = prev.get(f)) out.unshift(f)
    return out.join(" -> ")
}

const main = async () => {
    let failed = 0
    for (const rule of rules) {
        const { files, inputs } = await reached(rule)
        if (list) {
            console.log(`${rule.name}:\n  ${[...files].sort().join("\n  ")}`)
        }
        const bad = [...files].filter((f) =>
            rule.forbidden.some((re) => re.test(f))
        )
        if (!bad.length) continue
        failed++
        console.error(`check-edges: ${rule.name} reaches forbidden modules:`)
        for (const f of bad)
            console.error(`  ${f}\n    via ${chain(inputs, f)}`)
    }
    if (failed) {
        console.error(`check-edges: ${failed} rule(s) failed`)
        process.exit(1)
    }
    console.log(`motion: ${rules.length} import-edge rules hold`)
}

main().catch((e) => {
    console.error(e)
    process.exit(1)
})
