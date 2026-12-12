/**
 * Motion+ contract: the CommonJS build (S50 A.9 §28, D §97, S51 §9).
 * Motion+ suites run under Jest with `require("motion")`, often with fake
 * timers installed first. These tests load dist/cjs with Node's own
 * `require` (run `yarn build` first; skipped without a build).
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

const pkgDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../.."
)
const cjsDir = path.join(pkgDir, "dist", "cjs")
const hasBuild = fs.existsSync(path.join(cjsDir, "index.js"))
const req = createRequire(path.join(pkgDir, "package.json"))

const entries = [
    "motion",
    "motion/mini",
    "motion/react",
    "motion/react-sync",
    "motion/react-m",
    "motion/react-client",
    "motion/react-mini",
    "motion/react-animate-view",
]

/**
 * Requires `specifiers` from a fresh copy of the CommonJS build.
 */
const requireFresh = (...specifiers: string[]) => {
    for (const key of Object.keys(req.cache)) {
        if (key.startsWith(cjsDir)) delete req.cache[key]
    }
    return specifiers.map((s) => req(s))
}

/**
 * Runs `code` in a plain Node process (no DOM) from the package folder,
 * with `req` resolving like a dependent package. Returns its stdout.
 */
const runNode = (code: string) =>
    execFileSync(
        process.execPath,
        [
            "-e",
            `const req = require("module").createRequire(${JSON.stringify(
                path.join(pkgDir, "package.json")
            )});\n${code}`,
        ],
        { cwd: pkgDir, encoding: "utf8", env: { ...process.env } }
    )

describe.skipIf(!hasBuild)("CommonJS build", () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    test("entries resolve to dist/cjs through the require condition", () => {
        expect(req.resolve("motion")).toBe(path.join(cjsDir, "index.js"))
        expect(req.resolve("motion/react")).toBe(path.join(cjsDir, "react.js"))
        for (const entry of entries) {
            expect(req.resolve(entry).startsWith(cjsDir)).toBe(true)
        }
    })

    test("no dynamic import() remains", () => {
        const walk = (dir: string): string[] =>
            fs
                .readdirSync(dir, { withFileTypes: true })
                .flatMap((f) =>
                    f.isDirectory()
                        ? walk(path.join(dir, f.name))
                        : [path.join(dir, f.name)]
                )
        for (const file of walk(cjsDir)) {
            expect([
                file,
                /\bimport\(/.test(fs.readFileSync(file, "utf8")),
            ]).toEqual([file, false])
        }
    })

    test("§97 motion and motion/react share one copy of their state", () => {
        const [motion, react, sync, m] = requireFresh(
            "motion",
            "motion/react",
            "motion/react-sync",
            "motion/react-m"
        )
        for (const name of [
            "MotionGlobalConfig",
            "frame",
            "frameData",
            "visualElementStore",
            "MotionValue",
            "JSAnimation",
            "animate",
            "isDragActive",
        ]) {
            expect([name, react[name]]).toEqual([name, motion[name]])
            expect([name, sync[name]]).toEqual([name, motion[name]])
        }
        expect(motion.isMotionValue(react.motionValue(0))).toBe(true)
        expect(react.motionValue(0)).toBeInstanceOf(motion.MotionValue)
        expect(typeof m.div).toBe("object")

        // A flag set through one entry is seen through the other
        react.MotionGlobalConfig.skipAnimations = true
        expect(motion.MotionGlobalConfig.skipAnimations).toBe(true)
        react.MotionGlobalConfig.skipAnimations = false
    })

    test("§2 every entry requires in Node with no DOM globals", () => {
        const out = runNode(`
            for (const name of ["window", "document", "IntersectionObserver", "requestAnimationFrame"]) {
                if (typeof globalThis[name] !== "undefined") throw new Error(name + " is defined")
            }
            for (const entry of ${JSON.stringify(entries)}) req(entry)
            const { motionValue, animate } = req("motion")
            const v = motionValue(0)
            animate(v, 1, { duration: 0.1 })
            console.log("ok")
        `)
        expect(out.trim()).toBe("ok")
    })

    const trapScript = (load: string) => `(async () => {
            // React's own module-level checks are not Motion's
            req("react"); req("react-dom"); req("react/jsx-runtime")
            await import("react"); await import("react/jsx-runtime")
            const accessed = []
            const trap = (name) => new Proxy(function () {}, {
                get: (_, key) => (accessed.push(name + "." + String(key)), undefined),
                apply: () => (accessed.push(name + "()"), undefined),
                construct: () => (accessed.push("new " + name), {}),
            })
            for (const name of [
                "window", "document", "navigator", "location", "matchMedia",
                "requestAnimationFrame", "cancelAnimationFrame",
                "requestIdleCallback", "IntersectionObserver",
                "ResizeObserver", "MutationObserver", "getComputedStyle",
                "HTMLElement", "SVGElement", "Element", "CSS",
                "ScrollTimeline", "ViewTimeline",
            ]) globalThis[name] = trap(name)
            const realPerformance = globalThis.performance
            Object.defineProperty(globalThis, "performance", {
                configurable: true,
                value: new Proxy(realPerformance, {
                    get: (t, key) => (accessed.push("performance." + String(key)), Reflect.get(t, key)),
                }),
            })
            for (const timer of ["setTimeout", "setInterval", "queueMicrotask"]) {
                const original = globalThis[timer]
                globalThis[timer] = (...args) => (accessed.push(timer + "()"), original(...args))
            }
            for (const entry of ${JSON.stringify(entries)}) ${load}
            console.log(JSON.stringify(accessed))
        })()`

    test("no DOM or timer access while requiring", () => {
        const out = runNode(trapScript("req(entry)"))
        expect(JSON.parse(out.trim().split("\n").pop()!)).toEqual([])
    })

    test("no DOM or timer access while importing the ES modules", () => {
        const out = runNode(
            trapScript(
                'await import(require("url").pathToFileURL(req.resolve(entry).replace(/cjs(.*)\\.js$/, "es$1.mjs")).href)'
            )
        )
        expect(JSON.parse(out.trim().split("\n").pop()!)).toEqual([])
    })

    test("#41 §28 Jest-style fake timers installed before require drive animations", async () => {
        vi.useFakeTimers({
            // What jest.useFakeTimers() fakes by default
            toFake: [
                "setTimeout",
                "clearTimeout",
                "setInterval",
                "clearInterval",
                "setImmediate",
                "clearImmediate",
                "Date",
                "requestAnimationFrame",
                "cancelAnimationFrame",
                "requestIdleCallback",
                "cancelIdleCallback",
                "performance",
            ],
        })
        const [{ animate, motionValue, frame }] = requireFresh("motion")
        const v = motionValue(0)
        animate(v, 1, { duration: 0.3, ease: "linear" })
        await vi.advanceTimersByTimeAsync(150)
        expect(v.get()).toBeGreaterThan(0.3)
        expect(v.get()).toBeLessThan(0.7)
        await vi.advanceTimersByTimeAsync(300)
        expect(v.get()).toBe(1)

        const update = vi.fn()
        frame.update(update, true)
        await vi.advanceTimersByTimeAsync(100)
        expect(update.mock.calls.length).toBeGreaterThan(3)
        const { cancelFrame } = req("motion")
        cancelFrame(update)
    })

    test("§1.5 motion/react renders to a string from CommonJS", () => {
        const out = runNode(`
            const React = req("react")
            const { renderToString } = req("react-dom/server")
            const { motion } = req("motion/react")
            console.log(renderToString(React.createElement(motion.div, {
                "data-testid": "a", initial: { opacity: 0 }, animate: { opacity: 1 },
            })))
        `)
        // (an initial opacity of 0 renders as 0.001)
        expect(out).toMatch(/data-testid="a" style="opacity:0(\.001)?"/)
    })
})
