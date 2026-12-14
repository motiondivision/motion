/**
 * Maps the legacy specifiers that the dev apps' test pages import to the
 * public entries of packages/motion (resolved through its "exports").
 *
 * Bare "framer-motion" was the build with every feature bundled, so it maps
 * to motion/react-sync; "framer-motion/async" was the on-demand build, so it
 * maps to motion/react.
 *
 * MOTION_SRC=1 resolves the public entries to packages/motion/src instead of
 * dist/ (no build needed; the on-demand feature files then have source
 * names, so tests/react/async-features.spec.ts needs dist).
 */
import path from "path"
import { fileURLToPath } from "url"

const pkg = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../packages/motion"
)

const legacy = {
    "framer-motion": "motion/react-sync",
    "framer-motion/dom": "motion",
    "framer-motion/dom/mini": "motion/mini",
    "framer-motion/m": "motion/react-m",
    "framer-motion/mini": "motion/react-mini",
    "framer-motion/client": "motion/react-client",
    "framer-motion/async": "motion/react",
    "framer-motion/async-client": "motion/react-client",
    "motion-dom": "motion",
    "motion-utils": "motion",
}

const entries = {
    motion: "index",
    "motion/mini": "mini",
    "motion/react": "react",
    "motion/react-client": "react-client",
    "motion/react-m": "react-m",
    "motion/react-mini": "react-mini",
    "motion/react-sync": "react-sync",
    "motion/react-animate-view": "react-animate-view",
}

const exact = (s) => new RegExp(`^${s.replace(/[/\-]/g, "\\$&")}$`)

const toSrc = (specifier) =>
    process.env.MOTION_SRC
        ? path.join(pkg, "src", entries[specifier] + ".ts")
        : specifier

/**
 * Motion 15's internal projection node API, for its projection test pages
 * (public/projection): a test-only adapter over this package's layout
 * core, served from source. It is not part of the package.
 */
const projectionAdapter = path.join(pkg, "test/projection/adapter.ts")

export const motionAliases = [
    { find: exact("framer-motion/projection"), replacement: projectionAdapter },
    ...Object.entries(legacy).map(([from, to]) => ({
        find: exact(from),
        replacement: toSrc(to),
    })),
    ...(process.env.MOTION_SRC
        ? Object.keys(entries).map((s) => ({
              find: exact(s),
              replacement: toSrc(s),
          }))
        : []),
]

/**
 * The dev server doesn't bundle, so a page that imports all of motion/react
 * also loads the drag and layout code with the page. Motion's own fetches of
 * its feature files are marked ?lazy, so a test can hold only those back
 * (tests/react/async-features.spec.ts).
 */
export const markFeatureFetches = () => ({
    name: "mark-motion-feature-fetches",
    transform(code, id) {
        if (!/packages[\\/]motion[\\/]dist[\\/]es[\\/]/.test(id)) return
        return code.replace(
            /(import\(\s*["'][^"']*\/features\/[\w-]+\.mjs)(["'])/g,
            "$1?lazy$2"
        )
    },
})
