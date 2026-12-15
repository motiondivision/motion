/**
 * `motion/react`, with `motion` components that bundle all their features
 * and fetch nothing.
 *
 * It's for a build that can't fetch code later, like one that writes a
 * single file. There, the layout and drag code `motion/react` would fetch
 * goes in the file anyway, and esbuild wraps each module that code shares
 * with the rest of the file in a lazy initialiser.
 *
 * For hook-only entries, this also keeps esbuild from including a
 * shared chunk for those features when splitting is enabled.
 */
export * from "framer-motion"

/**
 * There's nothing to fetch. Here so code written for `motion/react` runs
 * with either entry.
 */
export const preloadFeatures = () => Promise.resolve([] as void[])
