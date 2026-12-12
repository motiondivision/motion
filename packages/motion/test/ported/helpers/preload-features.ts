/**
 * Jest ran the React tests against a build whose `motion` components include
 * layout and drag from the start. The ESM build fetches that code the first
 * time a component needs it, so tests whose first interaction relies on it
 * import this module, which awaits `preloadFeatures()` as the docs advise
 * for other test runners (react-drag, react-upgrade-guide).
 *
 * Not global: preloading registers every feature, which would give `m`
 * components inside <LazyMotion features={domAnimation}> features they must
 * not have.
 */
import { preloadFeatures } from "motion/react"

await preloadFeatures()
