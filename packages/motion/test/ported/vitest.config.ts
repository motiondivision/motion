import { defineConfig } from "vitest/config"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * MOTION_PKG: directory of the `motion` package under test (it must have a
 * package.json with an "exports" map and built files). Default: the old
 * implementation's build.
 */
const pkgDir = path.resolve(
  process.env.MOTION_PKG || "/home/user/motion-base/packages/motion"
)
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"))

const specifiers = [
  "motion",
  "motion/mini",
  "motion/react",
  "motion/react-m",
  "motion/react-mini",
  "motion/react-client",
  "motion/react-sync",
  "motion/react-animate-view",
]

function entryFile(specifier: string) {
  const sub = "." + specifier.slice("motion".length)
  let target = pkg.exports?.[sub]
  if (target && typeof target === "object") {
    target = target.import ?? target.module ?? target.default ?? target.require
    if (target && typeof target === "object") target = target.default
  }
  if (!target && sub === ".") target = pkg.module ?? pkg.main
  if (!target) throw new Error(`${pkgDir} does not export "${sub}"`)
  return path.join(pkgDir, target)
}

// Longest specifiers first so "motion" does not swallow "motion/react".
const alias = specifiers
  .sort((a, b) => b.length - a.length)
  .map((s) => ({
    find: new RegExp(`^${s.replace("/", "\\/")}$`),
    replacement: entryFile(s),
  }))

const shared = {
  globals: true,
  environment: "jsdom",
  testTimeout: 20000,
  server: {
    deps: {
      // Process the package under test (and its own motion deps) through
      // Vite so that React and other deps are deduplicated.
      inline: [pkgDir, /framer-motion/, /motion-dom/, /motion-utils/, /[\\/]motion[\\/]/],
    },
  },
}

export default defineConfig({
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
    ],
  },
})
